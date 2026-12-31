import { Quaternion, Vector3 } from 'three'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { Car, type Controls } from './car'
import { Pavement } from './pavement'
import { loadJolt } from './physics/jolt'
import type { World } from './physics/World'
import { PARKING } from './roadStandards'
import { openMap, openWorld } from './testMap'
import type { Parking, Stall } from './track'
import { coupe } from './vehicles/coupe'

const DT = 1 / 120
const LONG = 300_000
const MAP = 'haruna' // the one with junctions and car parks

const jolt = await loadJolt()
// The windows of the buildings are drawn on a canvas, which Node does not have.
vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect: () => {} }) }) })

type Spot = [x: number, z: number]

it('knows the height and the slope of a triangle, and nothing beside it', () => {
  const pavement = new Pavement({ tiles: [{ points: [[0, 1, 0], [0, 1, 4], [4, 3, 0]], triangles: [0, 1, 2] }] })
  expect(pavement.groundAt(1, 1)).toEqual({ height: 1.5, east: 0.5, south: expect.closeTo(0) })
  expect(pavement.groundAt(3, 3)).toBeNull()
  expect(pavement.groundAt(-1, 1)).toBeNull()
})

describe(`Map ${MAP}`, () => {
  const map = openMap(MAP)
  const { data, terrain, pavement, network } = map
  const { tracks } = network
  let world: World | null = null
  let shared: Car | null = null
  const getCar = () => {
    world ??= openWorld(jolt, map)
    return (shared ??= new Car(world, network, coupe))
  }
  afterAll(() => world?.dispose())

  const points = data.pavement.tiles.flatMap((tile) => tile.points)
  const middles = data.pavement.tiles.flatMap(({ points: all, triangles }) =>
    Array.from({ length: triangles.length / 3 }, (_, i) => [0, 1, 2].map((axis) => [0, 1, 2].reduce((sum, k) => sum + all[triangles[3 * i + k]!]![axis]! / 3, 0)) as [number, number, number]))

  /** Road points around each square of 10 m. */
  const cellOf = (x: number, z: number) => `${Math.floor(x / 10)},${Math.floor(z / 10)}`
  const roadsAt = new Map<string, { track: (typeof tracks)[number]; index: number }[]>()
  for (const track of tracks) {
    track.points.forEach(([x, , z], index) => {
      if (index % 8) return
      for (const dx of [-10, 0, 10]) {
        for (const dz of [-10, 0, 10]) {
          const key = cellOf(x + dx, z + dz)
          const known = roadsAt.get(key)
          if (known) known.push({ track, index })
          else roadsAt.set(key, [{ track, index }])
        }
      }
    })
  }

  it('is level with the roads it touches', () => {
    const steps = points.flatMap(([x, y, z]) => {
      // Where two roads overlap, one of them.
      const shared = (roadsAt.get(cellOf(x, z)) ?? []).flatMap(({ track, index }) => {
        const spot = track.locate(x, z, index, 12)
        const edge = (spot.lateral < 0 ? track.left : track.right)[spot.index]!
        const [px, , pz] = track.points[spot.index]!
        return spot.past || Math.hypot(px - x, pz - z) > edge ? [] : [Math.abs(y - spot.height)]
      })
      return shared.length ? [{ x, z, step: Math.min(...shared) }] : []
    }).sort((a, b) => b.step - a.step)
    console.info(`${steps.length} spots shared with a road, worst steps ${steps.slice(0, 5).map(({ x, z, step }) => `${step.toFixed(3)} at ${x.toFixed(0)},${z.toFixed(0)}`).join(' | ')}`)
    expect(steps.length).toBeGreaterThan(100)
    expect(steps[0]!.step).toBeLessThan(0.1)
  }, LONG)

  it('lies over the terrain, without a cliff in it', () => {
    const showing = [...points, ...middles].map(([x, y, z]) => ({ x, z, over: terrain.heightAt(x, z) - y })).sort((a, b) => b.over - a.over)
    // Over a metre: some triangles of the border are thinner than the precision of the file.
    const steep = middles.flatMap(([x, y, z]) => [[1, 0], [0, 1]].flatMap(([dx, dz]) => {
      const there = pavement.groundAt(x + dx!, z + dz!)
      return there ? [{ x, z, slope: Math.abs(there.height - y) }] : []
    })).sort((a, b) => b.slope - a.slope)
    console.info(`terrain over the asphalt: ${showing[0]!.over.toFixed(3)} m; steepest ${steep.slice(0, 5).map(({ x, z, slope }) => `${slope.toFixed(2)} at ${x.toFixed(0)},${z.toFixed(0)}`).join(' | ')}`)
    expect(showing[0]!.over).toBeLessThan(0)
    // The steepest: the side of a real ramp cut into a car park, over a metre or two.
    expect(steep[0]!.slope).toBeLessThan(0.7)
  })

  /** Corners and sides of a rectangle in front of, or on, a stall. */
  const spotsOf = ({ at: [x, , z], angle, width }: Stall, from: number, to: number): Spot[] =>
    [0, 0.25, 0.5, 0.75, 1].flatMap((share) => [-1, 0, 1].map((side): Spot => {
      const ahead = from + (to - from) * share
      const right = side * (width / 2 - 0.1)
      return [x + Math.cos(angle) * ahead - Math.sin(angle) * right, z + Math.sin(angle) * ahead + Math.cos(angle) * right]
    }))
  const covers = ({ at: [x, , z], angle, width }: Stall, [px, pz]: Spot) => {
    const [dx, dz] = [px - x, pz - z]
    return Math.abs(dx * Math.cos(angle) + dz * Math.sin(angle)) < PARKING.stall.length / 2 && Math.abs(-dx * Math.sin(angle) + dz * Math.cos(angle)) < width / 2
  }

  it('is as smooth as a road inside the car parks', () => {
    const [speed, reach] = [8, 2.5] // m/s, and metres between two axles
    const shakes = data.parkings.flatMap(({ outline, ways }) => {
      const [xs, zs] = [outline.map(([x]) => x), outline.map(([, z]) => z)]
      const found: number[] = []
      for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) {
        for (let z = Math.min(...zs); z <= Math.max(...zs); z += 2) {
          const here = pavement.groundAt(x, z)?.height
          // The ramp from the road has the slope it needs.
          if (here === undefined || roadsAt.has(cellOf(x, z)) || ways.some((way) => way.some(([a, b]) => Math.hypot(a - x, b - z) < 10))) continue
          for (const [dx, dz] of [[reach, 0], [0, reach]] as const) {
            const [before, after] = [pavement.groundAt(x - dx, z - dz)?.height, pavement.groundAt(x + dx, z + dz)?.height]
            if (before !== undefined && after !== undefined) found.push((speed / reach) ** 2 * Math.abs(before - 2 * here + after))
          }
        }
      }
      return found
    }).sort((a, b) => a - b)
    console.info(`smoothness: ${shakes.length} spots, 99 % under ${shakes[Math.floor(shakes.length * 0.99)]!.toFixed(2)} m/s², at most ${shakes.at(-1)!.toFixed(2)}`)
    expect(shakes.length).toBeGreaterThan(1000)
    expect(shakes[Math.floor(shakes.length * 0.99)]).toBeLessThan(1)
    expect(shakes.at(-1)).toBeLessThan(3) // a car park on two levels
  })

  it('has stalls inside their car park, none on another nor across an aisle', () => {
    const half = PARKING.stall.length / 2
    const wrong = data.parkings.flatMap(({ stalls }, i) =>
      stalls.flatMap((stall) => {
        const own = spotsOf(stall, -half + 0.1, half - 0.1)
        const aisle = spotsOf(stall, half + 0.1, half + PARKING.aisle - 0.1)
        const isPaved = ([x, z]: Spot) => pavement.groundAt(x, z) !== null || !network.nearest(x, z).isBeside
        const others = stalls.filter((other) => other !== stall)
        const faults = [
          own.every(([x, z]) => pavement.groundAt(x, z)) ? '' : 'out',
          aisle.every(isPaved) ? '' : 'no aisle',
          own.some((spot) => others.some((other) => covers(other, spot))) ? 'overlap' : '',
          aisle.some((spot) => others.some((other) => covers(other, spot))) ? 'blocked' : '',
        ].filter(Boolean)
        return faults.length ? [`${i}: ${faults.join()} ${stall.at}`] : []
      }))
    expect(data.parkings.flatMap(({ stalls }) => stalls).length).toBeGreaterThan(1000)
    expect(wrong).toEqual([])
  }, LONG)

  it('keeps poles, rails and buildings out of the car parks', () => {
    const poles = tracks.flatMap((track) => [
      ...track.signs.filter(({ kind }) => kind !== 'disabled').map(({ at, side }) => track.standAt(at, side)),
      ...track.lamps.map(({ at, side }) => track.standAt(at, side)),
    ])
    expect(poles.filter(([x, , z]) => pavement.groundAt(x, z))).toEqual([])
    // A rail beside the lanes never closes the way into something paved.
    const closed = tracks.flatMap((track, road) => ([-1, 1] as const).flatMap((side) =>
      (side < 0 ? track.leftRail : track.rightRail).flatMap((offset, i) => {
        if (offset === null || track.isInTunnel(i)) return []
        // Further than the rim of a corner, a few centimetres of asphalt behind the rail.
        const isOpen = [0.6, 1.2].every((beyond) => {
          const [x, , z] = track.pointAt(i, side * (offset + beyond), 0)
          return pavement.groundAt(x, z)
        })
        return isOpen ? [`${road}@${i}`] : []
      })))
    expect(closed).toEqual([])
  })

  /** Stops the car somewhere, looking at a point. */
  const put = (car: Car, [x, z]: Spot, [tx, tz]: Spot) => {
    const near = network.nearest(x, z)
    car.placeAt(near.track, near.distance)
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(x - tx, z - tz))
    const { body } = (car as unknown as { chassis: { body: InstanceType<typeof jolt.Body> } }).chassis
    const zero = new jolt.Vec3(0, 0, 0)
    world!.bodies.SetPositionRotationAndVelocity(body.GetID(), new jolt.RVec3(x, near.height + 0.1, z), new jolt.Quat(turn.x, turn.y, turn.z, turn.w), zero, zero)
  }

  /** Drives along a path of points close to each other. Gives what went wrong, or null. */
  const follow = (car: Car, path: Spot[], seconds: number): string | null => {
    put(car, path[0]!, path[1]!)
    let at = 0
    let far = 0
    const touched = new Set<string>()
    const { onContact } = world!
    world!.onContact = (touch) => {
      if (touch.surface !== 'road') touched.add(touch.surface)
      return onContact(touch)
    }
    try {
    for (let step = 0; step < seconds / DT; step++) {
      const gapTo = (i: number) => Math.hypot(path[i]![0] - car.x, path[i]![1] - car.z)
      for (let i = at; i < Math.min(path.length, at + 8); i++) if (gapTo(i) < gapTo(at)) at = i
      far = Math.max(far, gapTo(at))
      if (at >= path.length - 5) return null
      const [x, z] = path[Math.min(path.length - 1, at + 5)]!
      const angle = Math.atan2(car.x - x, car.z - z) - car.heading
      const turn = Math.atan2(Math.sin(angle), Math.cos(angle))
      const speed = car.forwardSpeed
      const controls: Controls = { throttle: speed < 2.5 ? 0.4 : 0, brake: speed > 3.5 ? 0.5 : 0, steer: Math.max(-1, Math.min(1, turn * 2.5)), handbrake: false }
      car.step(DT, controls)
      if (step > 1 / DT && car.position.y < car.road.height - 1) return `fell at ${car.x.toFixed(0)},${car.z.toFixed(0)}`
    }
    return `stuck at ${car.x.toFixed(0)},${car.z.toFixed(0)}, at ${at} of ${path.length}, touched ${[...touched].join()}, ${far.toFixed(1)} m off its path`
    } finally {
      world!.onContact = onContact
    }
  }
  /** A point every metre, angles rounded as anyone drives them: `ease` metres before and after. */
  const spread = (path: Spot[], ease: number): Spot[] => {
    const dense = path.flatMap((a, i) => {
      const b = path[i + 1]
      if (!b) return [a]
      const count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])))
      return Array.from({ length: count }, (_, k): Spot => [a[0] + ((b[0] - a[0]) * k) / count, a[1] + ((b[1] - a[1]) * k) / count])
    })
    return dense.map((_, i) => {
      const reach = Math.min(ease, i, dense.length - 1 - i)
      const near = dense.slice(i - reach, i + reach + 1)
      return [near.reduce((sum, p) => sum + p[0], 0) / near.length, near.reduce((sum, p) => sum + p[1], 0) / near.length]
    })
  }

  /** There has to be one good line. */
  const drive = (car: Car, path: Spot[]): string | null => {
    let fault: string | null = null
    for (const ease of [7, 10, 4, 13]) {
      const line = spread(path, ease)
      fault = follow(car, line, Math.max(25, line.length / 2)) // at 2.5 m/s at least
      if (!fault) return null
    }
    return fault
  }

  const opened = data.parkings.flatMap((parking, i): [string, Parking][] => (parking.access ? [[`${i} ${parking.name ?? ''}`, parking]] : []))
  it('lets a car into every open car park and out of it', () => {
    const car = getCar()
    const failed = opened.flatMap(([name, { ways }]) =>
      ways.flatMap((way, k) => {
        const { track, index } = network.nearest(...way[0]!)
        const last = track.points.length - 1
        // From the road, along it for a while, then in.
        const before = [-14, 14].map((d) => Math.min(last, Math.max(0, index + d))).map((i): Spot => [track.points[i]![0], track.points[i]![2]])
        // Some are at a slant: they are made for one direction.
        const [start, inner] = [way[0]!, way[Math.min(way.length - 1, 5)]!]
        const towards = ([x, z]: Spot) => (x - start[0]) * (inner[0] - start[0]) + (z - start[1]) * (inner[1] - start[1])
        const easy = before.toSorted((a, b) => towards(a) - towards(b))
        const inwards = easy.map((spot) => drive(car, [spot, ...way])).find((fault, i, all) => !fault || i === all.length - 1)
        const out = easy.map((spot) => drive(car, [...way.toReversed(), spot])).find((fault, i, all) => !fault || i === all.length - 1)
        return [inwards && `into ${name} by ${k}: ${inwards}`, out && `out of ${name} by ${k}: ${out}`].filter((fault) => typeof fault === 'string')
      }))
    expect(opened.length).toBeGreaterThan(25)
    expect(failed).toEqual([])
  }, LONG)

  it('lets a car turn at every junction, both ways', () => {
    const car = getCar()
    const REACH = 18
    const failed: string[] = []
    let count = 0
    const done = new Set<string>()
    tracks.forEach((track, road) => {
      for (const link of track.links) {
        const other = tracks[link.road]!
        const key = [road, link.road].sort((a, b) => a - b).join() + `:${Math.round(track.points[link.at]![0] / 30)},${Math.round(track.points[link.at]![2] / 30)}`
        if (done.has(key)) continue
        done.add(key)
        const along = (t: typeof track, from: number, way: number): Spot[] | null => {
          const end = from + way * REACH
          if (end < 0 || end >= t.points.length) return null
          return Array.from({ length: 5 }, (_, k) => t.points[from + (way * REACH * (k + 1)) / 5 | 0]!).map(([x, , z]) => [x, z])
        }
        const middle: Spot = [track.points[link.at]![0], track.points[link.at]![2]]
        for (const a of [-1, 1]) {
          for (const b of [-1, 1]) {
            const [first, second] = [along(track, link.at, a), along(other, link.index, b)]
            if (!first || !second) continue
            const [p, q] = [first.at(-1)!, second.at(-1)!]
            const [u, v] = [Math.atan2(p[1] - middle[1], p[0] - middle[0]), Math.atan2(q[1] - middle[1], q[0] - middle[0])]
            if (Math.abs(Math.atan2(Math.sin(u - v), Math.cos(u - v))) < 1) continue // too sharp to turn at once
            // In a narrow street, a car swings out before it turns.
            const inside = Math.atan2((p[1] + q[1]) / 2 - middle[1], (p[0] + q[0]) / 2 - middle[0])
            const swings = [0, 1, 2].map((out): Spot => [middle[0] - out * Math.cos(inside), middle[1] - out * Math.sin(inside)])
            for (const isBack of [false, true]) {
              count++
              let fault: string | null = null
              for (const spot of swings) {
                const path = [...first.toReversed(), spot, ...second]
                fault = drive(car, isBack ? path.reverse() : path)
                if (!fault) break
              }
              if (fault) failed.push(`${road}@${link.at} to ${link.road}@${link.index} (${a},${b}): ${fault}`)
            }
          }
        }
      }
    })
    console.info(`${count} turns driven`)
    expect(count).toBeGreaterThan(40)
    // Two old streets of Ikaho, 3 m wide between walls: one of the ways to turn takes a manoeuvre.
    expect(failed.filter((fault) => !fault.startsWith('6@362 to 7@1 (1,1)'))).toEqual([])
    expect(failed.length).toBeLessThanOrEqual(1)
  }, LONG)
})
