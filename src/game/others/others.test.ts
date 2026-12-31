import { Box3, Mesh, Quaternion, Vector3 } from 'three'
import { expect, test, vi } from 'vitest'
import type { Blow, Car } from '../car'
import { CarModel } from '../scenery/carModel'
import { coupe } from '../vehicles/coupe'
import { Ghost } from './Ghost'
import { OtherCar, OtherCarShape } from './OtherCar'
import { POSE_SIZE, readPose, STEER } from './pose'
import { Recording } from './Recording'
import { Wreck } from '../damage/Wreck'
import { MOST_BLOWS, readBlow, readNote, writeBlows } from './notes'

const DT = 1 / 120
const NONE = { throttle: 1, brake: 0, steer: 0, handbrake: false }
const UP = new Vector3(0, 1, 0)
const LENGTH = 1000

/** A car on a straight stage, at `z` metres from the start. */
const carAt = (z: number) => ({
  position: new Vector3(0, 0, -z),
  rotation: new Quaternion(),
  forwardSpeed: 0,
  wheels: Array.from({ length: 4 }, () => ({ position: new Vector3(0, 0.3, 0), rotation: new Quaternion() })),
}) as unknown as Car

/** Drives the whole stage at one speed, from the start. `each` sees every step. */
function drive(ghost: Ghost, speed: number, each?: (time: number, z: number) => void): number {
  ghost.restart()
  for (let i = 1; ; i++) {
    const [time, z] = [i * DT, i * DT * speed]
    const isOver = z >= LENGTH
    const race = { phase: isOver ? 'finished' as const : 'racing' as const, time, progress: Math.min(1, z / LENGTH), car: carAt(z) }
    ghost.step(race, NONE)
    ghost.update(race.car.position, new Vector3(0, 0, 50), DT)
    each?.(time, z)
    if (isOver) return time
  }
}

test('only a faster run becomes the ghost, from the next start', () => {
  const onBest = vi.fn<(run: Recording) => void>()
  const ghost = new Ghost(coupe, DT, null, onBest)
  const first = drive(ghost, 20)
  expect(ghost.car.root.visible).toBe(false) // nothing to race against yet
  drive(ghost, 18)
  expect(onBest).toHaveBeenCalledTimes(1)
  drive(ghost, 25)
  expect(onBest).toHaveBeenCalledTimes(2)
  expect(onBest.mock.calls.map(([run]) => run.time)).toEqual([first, expect.closeTo(40, 1)])
})

test('the ghost is where the player was at the same time, and the gap is the one of the clock', () => {
  const ghost = new Ghost(coupe, DT, null, () => {})
  const best = drive(ghost, 20)
  const last = drive(ghost, 16, (time, z) => {
    if (time < 1 || time > best - 1) return
    expect(-ghost.car.root.position.z).toBeCloseTo(20 * time, 1)
    expect(ghost.read({ phase: 'racing', time, progress: z / LENGTH })!.gap).toBeCloseTo(time - z / 20, 1)
  })
  expect(ghost.read({ phase: 'finished', time: last, progress: 1 })!.gap).toBeCloseTo(last - best, 6)
})

test('a recording comes back as it was, and nothing else passes for one', () => {
  const poses = [0, 1, 2].map((i) => readPose({ ...carAt(i), rotation: new Quaternion().setFromAxisAngle(UP, i / 10) } as Car, NONE, i / 2))
  const bytes = new Recording(0.1, poses).write()
  const [kept, out] = [Recording.read(bytes.buffer)!, new Float32Array(POSE_SIZE)]
  expect(kept.time).toBeCloseTo(0.1)
  expect(new Quaternion().fromArray(kept.at(0.025, out), 3).angleTo(new Quaternion().setFromAxisAngle(UP, 0.05))).toBeLessThan(1e-3)
  expect(kept.at(99, out)[2]).toBe(-2)
  expect(kept.whenAt(0.75)).toBeCloseTo(0.075)
  bytes[5] = NaN
  for (const wrong of [bytes.buffer, new ArrayBuffer(0), new ArrayBuffer(7), new Float32Array(2 + 2 * POSE_SIZE).buffer]) expect(Recording.read(wrong)).toBeNull()
})

test('the front wheels turn as they did, however far they have rolled', () => {
  const car = carAt(0)
  car.wheels[0]!.rotation.setFromAxisAngle(UP, 0.3).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 2.5))
  expect(readPose(car, NONE, 0)[STEER]).toBeCloseTo(0.3)
})

test('the light car has the size of the real one', () => {
  const [real, light] = [new CarModel(coupe).body, new OtherCar(new OtherCarShape(coupe)).root].map((root) => new Box3().setFromObject(root))
  expect(light!.max.z).toBeCloseTo(real!.max.z, 2)
  expect(light!.min.z).toBeCloseTo(real!.min.z, 2)
  expect(light!.max.y).toBeCloseTo(real!.max.y, 2)
  expect(light!.max.x).toBeCloseTo(real!.max.x, 1)
})

const { length, width, height } = coupe.dimensions
const crash = (speed: number): Blow => ({ box: new Box3(new Vector3(-width / 2, 0.2, -length / 2), new Vector3(0, height, -length / 2)), push: new Vector3(0, 0, 1), speed })

test('a crash gives the same dents on the screen of the others, and a repair takes them away', () => {
  const real = new Wreck(new CarModel(coupe), coupe)
  const shape = new OtherCarShape(coupe, true)
  const before = Float32Array.from(shape.shell.getAttribute('position').array)
  for (const speed of [4, 9]) {
    const since = real.blows.length
    real.take([crash(speed)])
    const note = readNote(JSON.parse(JSON.stringify(writeBlows(real.repairs, real.blows, since))))
    if (note?.kind !== 'blows') throw new Error('not understood')
    expect(note).toMatchObject({ from: since, repairs: 0 })
    shape.dent(note.blows.map(readBlow))
  }
  real.model.body.updateMatrixWorld(true)
  const spots = new Set<string>()
  const keyOf = ({ x, y, z }: Vector3) => [x, y, z].map((value) => Math.round(value * 50)).join()
  const spot = new Vector3()
  const lost = [...real.model.parts].filter(([name]) => real.stateOf(name) === 'lost')
  expect(lost.length).toBeGreaterThan(0)
  for (const [, { group }] of lost) group.removeFromParent()
  real.model.body.traverse((object) => {
    if (!(object instanceof Mesh) || real.model.lamps.some(({ mesh, isBroken }) => mesh === object && isBroken)) return
    const position = object.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      spot.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld)
      for (const [dx, dy, dz] of [[0, 0, 0], [0.005, 0.005, 0.005], [-0.005, -0.005, -0.005]] as const) spots.add(keyOf(spot.clone().add(new Vector3(dx, dy, dz))))
    }
  })
  const position = shape.shell.getAttribute('position')
  let missing = 0
  expect(position.array).not.toEqual(before)
  for (let i = 0; i < position.count; i++) if (spot.fromBufferAttribute(position, i).lengthSq() && !spots.has(keyOf(spot))) missing++
  expect(missing / position.count).toBeLessThan(0.02) // only roundings
  shape.repair()
  expect(position.array.every((value, i) => Math.abs(value - before[i]!) < 1e-6)).toBe(true)
})

test('only real notes get in from another player', () => {
  const blow = crash(5)
  const note = writeBlows(2, Array.from({ length: MOST_BLOWS + 30 }, () => blow))
  expect(note).toMatchObject({ from: 30 })
  expect(readNote(note)).toEqual(note)
  expect(readNote({ kind: 'say', word: 'nice', more: 1 })).toEqual({ kind: 'say', word: 'nice' })
  for (const wrong of [null, 'say', [], { kind: 'say', word: 'toString' }, { kind: 'blows', repairs: 0, from: 0, blows: [[1, 2]] }, { kind: 'blows', repairs: 0, from: 0, blows: [Array(10).fill(1e9)] }, { kind: 'blows', repairs: -1, from: 0, blows: [] }]) expect(readNote(wrong)).toBeNull()
})
