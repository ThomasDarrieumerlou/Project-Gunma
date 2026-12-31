import { Quaternion, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { coupe } from '../vehicles/coupe'
import { SnowTracks, trackSettings } from './SnowTracks'

const carAt = (z: number, isStanding = true) => ({
  position: new Vector3(0, 0, z), rotation: new Quaternion(), isStanding, spec: coupe,
  wheels: [-0.8, 0.8, -0.8, 0.8].map((x, i) => ({ position: new Vector3(x, coupe.dimensions.wheelRadius, i < 2 ? -1.3 : 1.3), rotation: new Quaternion() })),
  road: { track: { isInTunnel: () => false }, index: 0 },
}) as unknown as Parameters<SnowTracks['update']>[0]

/** Metres of track left by the first wheel, and the longest piece. */
function read({ mesh }: SnowTracks) {
  const at = mesh.geometry.getAttribute('position')
  const lengths = Array.from({ length: at.count / 16 }, (_, i) => Math.abs(at.getZ(16 * i) - at.getZ(16 * i + 2)))
  return { total: lengths.reduce((sum, length) => sum + length, 0), longest: Math.max(...lengths) }
}

it('leaves tracks in the snow only, without a gap, and they melt with it', () => {
  const tracks = new SnowTracks()
  for (let z = 0; z > -50; z -= 0.3) tracks.update(carAt(z), { cover: 0.1 })
  expect([tracks.mesh.visible, read(tracks).total]).toEqual([false, 0])
  for (let z = 0; z > -50; z -= 0.3) tracks.update(carAt(z), { cover: 1 })
  expect(tracks.mesh.visible).toBe(true)
  expect(read(tracks).total).toBeGreaterThan(48.5)
  tracks.update(carAt(-50), { cover: 0 })
  expect([tracks.mesh.visible, read(tracks).total]).toEqual([false, 0])
})

it('draws no line across a jump, nor in the air, and forgets the oldest', () => {
  const tracks = new SnowTracks()
  for (const start of [0, -900]) for (let z = 0; z > -20; z -= 0.5) tracks.update(carAt(start + z), { cover: 1 })
  expect(read(tracks).longest).toBeLessThan(1.1)
  const { total } = read(tracks)
  for (let z = -920; z > -940; z -= 0.5) tracks.update(carAt(z, false), { cover: 1 })
  expect(read(tracks).total).toBe(total)
  for (let z = -940; z > -4000; z -= 0.6) tracks.update(carAt(z), { cover: 1 })
  expect(read(tracks).total).toBeLessThan(trackSettings.pieces * 0.61)
})
