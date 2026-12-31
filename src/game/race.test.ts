import { readdirSync, readFileSync } from 'node:fs'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { Car, type Controls } from './car'
import type { MapInfo } from './maps'
import { Race, type GameMode } from './race'
import { loadJolt } from './physics/jolt'
import type { World } from './physics/World'
import { lateralOf, layOut } from './scenery/groundMarks'
import { RoadNetwork } from './network'
import { EDGE_SLOPE, LINE_SLOPE, SINGLE_LANE } from './roadStandards'
import { KERB, POINT_SPACING, Track, VERGE_STEPS } from './track'
import { openMap, openWorld } from './testMap'
import { coupe } from './vehicles/coupe'

const maps = JSON.parse(readFileSync('public/maps/index.json', 'utf8')) as MapInfo[]
const DT = 1 / 120
const LONG_DRIVE = 300_000 // ms to simulate up to 18 km
const FULL: Controls = { throttle: 1, brake: 0, steer: 0, handbrake: false }

const jolt = await loadJolt()
// The windows of the buildings are drawn on a canvas, which Node does not have.
vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect: () => {} }) }) })

/** Aims at a point further down the road and slows down for bends. `way`: -1 towards the start of the road. */
function autopilot({ car }: Race, track: Track, index = car.road.index, way = 1): Controls {
  const angleTo = (ahead: number) => {
    const [x, , z] = track.points[Math.max(0, Math.min(track.points.length - 1, index + (way * ahead) / POINT_SPACING))]!
    const angle = Math.atan2(car.x - x, car.z - z) - car.heading
    return Math.atan2(Math.sin(angle), Math.cos(angle))
  }
  const bend = Math.max(Math.abs(angleTo(12)), Math.abs(angleTo(28)))
  const target = Math.max(5, Math.min(track.halfWidths[index]! * 6, 22 - bend * 30))
  const speed = Math.max(0, car.forwardSpeed)
  return {
    throttle: speed < target ? 0.6 : 0,
    brake: speed > target + 1 ? 0.8 : 0,
    steer: Math.max(-1, Math.min(1, angleTo(4 + Math.round(speed * 0.4)) * 2)),
    handbrake: false,
  }
}

/** Metres between the car and the nearest guard rail, or the end of the grass. */
const roomLeft = ({ car: { road } }: Race) => Math.min(road.left + road.lateral, road.right - road.lateral)

describe('Track', () => {
  it('measures side, width and banked height, positive to the right', () => {
    const north = new Track({
      names: [{ from: 0, name: 'North' }],
      walls: [],
      mouths: [],
      openLines: [],
      under: [],
      links: [],
      points: [[0, 0, 0], [0, 1, -10], [0, 2, -20]],
      halfWidths: [4, 5, 5],
      banks: [0.1, 0.1, 0],
      lanes: [2, 2, 2],
      lanesAhead: [1, 1, 1],
      laneWidths: [3, 3, 3],
      carriageways: [6, 6, 6],
      bays: [{ from: 1, side: 1, kind: 'lay-by', widths: [2] }],
      rails: [{ from: 0, to: 2, side: 1, inner: false, reason: 'mapped', kind: 'beam' }],
      sidewalks: [{ from: 0, side: -1, widths: [2, 2, 2] }],
      gutters: [], roadsides: [], delineators: [],
      signs: [],
      lamps: [],
      crossings: [],
      stopLines: [],
      marks: [],
      noOvertaking: [],
      verges: { left: [[100], [100], [100]], right: [[], [], []] },
      tunnels: [],
      bridges: [],
    })
    const position = north.locate(2, -5, 0)
    expect(position).toMatchObject({ index: 0, distance: 5, lateral: 2, left: expect.closeTo(6.5), right: 5.5, onGrass: false })
    expect(position.height).toBeCloseTo(0.5 + 2 * 0.1)

    // On the left: a raised sidewalk, then a bank that stops the car.
    const walking = north.locate(-5.5, -5, 0)
    expect(walking.onGrass).toBe(false)
    expect(walking.height).toBeCloseTo(0.5 - 5.5 * 0.1 + KERB)
  })
})

it('lists every map described in maps/', () => {
  const described = readdirSync('maps').map((file) => file.replace('.json', ''))
  expect(maps.map((map) => map.id).sort()).toEqual(described.sort())
})

describe.each(maps)('Map $id', ({ id }) => {
  const map = openMap(id)
  const { data, terrain, network } = map
  const { main } = network
  const alone = data.stages.map(({ road }) => new RoadNetwork([{ ...data.roads[road]!, links: [] }]))
  const worlds: World[] = []
  /** The same world as in the game. One per mode and stage: a car stays in its own. */
  const cars = new Map<string, Car>()
  const start = (mode: GameMode, which = 0) => {
    const roads = mode === 'free' ? network : alone[which]!
    const key = `${mode} ${which}`
    if (!cars.has(key)) {
      const world = openWorld(jolt, map)
      worlds.push(world)
      cars.set(key, new Car(world, roads, coupe))
    }
    const stage = data.stages[which]!
    return new Race(roads, mode === 'free' ? network.tracks[stage.road]! : roads.main, stage, mode, cars.get(key)!)
  }
  afterAll(() => worlds.forEach((world) => world.dispose()))

  it('has its signs and lamps beside the roads, never on one', () => {
    const { tracks } = network
    const poles = tracks.flatMap((track) => [...track.signs, ...track.lamps].map(({ at, side }) => track.standAt(at, side)))
    expect(poles.length).toBeGreaterThan(50)
    const buried = poles.filter(([x, , z]) =>
      tracks.some((track) =>
        track.points.some(([px, , pz], i) => {
          if (Math.hypot(px - x, pz - z) > 8) return false
          const { lateral, past, index } = track.locate(x, z, i)
          return !past && Math.abs(lateral) < (lateral < 0 ? track.left : track.right)[index]!
        }),
      ),
    )
    expect(buried).toEqual([])
  }, LONG_DRIVE)

  it('paints its marks inside the edge lines, and they fit on one sheet', () => {
    const cells = layOut(new Set(network.tracks.flatMap(({ marks }) => marks.map(({ kind }) => kind))))
    for (const track of network.tracks) {
      for (const mark of track.marks) {
        expect(Math.abs(lateralOf(track, mark)) + cells.get(mark.kind)!.width / 2).toBeLessThan(track.carriageways[mark.at]! / 2)
      }
    }
  })

  it('lies on the ground: never under it, never on a bank', () => {
    const gaps = network.tracks.flatMap((track) => track.points.flatMap((_, i) => {
      if (track.isInTunnel(i)) return []
      return [-track.left[i]!, 0, track.right[i]!].map((offset) => {
        const [x, y, z] = track.pointAt(i, offset, 0)
        return y - terrain.heightAt(x, z)
      })
    }))
    gaps.sort((a, b) => a - b)
    const at = (share: number) => gaps[Math.floor((gaps.length - 1) * share)]!
    console.info(`${id} road above ground: lowest ${at(0).toFixed(3)}, median ${at(0.5).toFixed(3)}, 99% ${at(0.99).toFixed(3)}, highest ${at(1).toFixed(3)} m`)
    expect(at(0)).toBeGreaterThan(0)

    // The terrain also stays under the finer ground drawn beside the road.
    const showing = network.tracks.flatMap((track) => ([-1, 1] as const).flatMap((side) =>
      (side < 0 ? track.verges.left : track.verges.right).flatMap((heights, i) => {
        if (track.isInTunnel(i)) return []
        const outer = side * (side < 0 ? track.leftPaved : track.rightPaved)[i]!
        const [, edge] = track.pointAt(i, outer, 0)
        return heights.map((height, k) => {
          const [x, , z] = track.pointAt(i, outer + side * VERGE_STEPS[k]!, 0)
          return terrain.heightAt(x, z) - edge - height / 100
        })
      }),
    ))
    expect(showing.reduce((highest, value) => Math.max(highest, value), -Infinity)).toBeLessThan(0.05)
  })

  it('has lanes that fit in the road', () => {
    const tooWide = network.tracks.flatMap((track) => track.halfWidths.filter((half, i) => track.carriageways[i]! / 2 > half - 0.2))
    expect(tooWide).toEqual([])
  })

  it('has lanes of a standard width, narrower only where the pavement is', () => {
    for (const track of network.tracks) {
      track.laneWidths.forEach((width, i) => {
        const count = track.lanes[i]!
        if (count > 1) expect(width).toBeGreaterThanOrEqual(2.5)
        expect(width).toBeLessThanOrEqual(count > 1 ? 3.5 : SINGLE_LANE)
        if (i && count === track.lanes[i - 1] && track.nameAt(i) === track.nameAt(i - 1)) {
          expect(Math.abs(width - track.laneWidths[i - 1]!)).toBeLessThan(0.5)
        }
      })
    }
  })

  it('has edges and lines that never jump', () => {
    const steepest = (values: number[]) => values.reduce((most, value, i) => Math.max(most, i ? Math.abs(value - values[i - 1]!) : 0), 0)
    for (const track of network.tracks) {
      expect(steepest(track.halfWidths)).toBeLessThan(EDGE_SLOPE * POINT_SPACING + 0.02)
      expect(steepest(track.carriageways) / 2).toBeLessThan(LINE_SLOPE * POINT_SPACING + 0.02)
    }
  })

  it.each(network.tracks.map((track, i) => [i, track] as const))('draws every bend of road %i smoothly', (_, track) => {
    let sharpest = 0
    for (let i = 1; i < track.points.length - 1; i++) {
      const [ax, , az] = track.points[i - 1]!
      const [bx, , bz] = track.points[i]!
      const [cx, , cz] = track.points[i + 1]!
      const turn = Math.atan2(cz - bz, cx - bx) - Math.atan2(bz - az, bx - ax)
      sharpest = Math.max(sharpest, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))))
    }
    console.info(`${id} sharpest corner between two road segments: ${((sharpest * 180) / Math.PI).toFixed(1)} degrees`)
    expect(sharpest).toBeLessThan(0.18)
  })

  it.each(network.tracks.map((track, i) => [i, track] as const))('never folds the inner edge of a bend on road %i', (_, track) => {
    const edge = (i: number, side: number) => {
      const [ax, , az] = track.points[Math.max(0, i - 1)]!
      const [bx, , bz] = track.points[Math.min(track.points.length - 1, i + 1)]!
      const [x, , z] = track.points[i]!
      const offset = (side < 0 ? -track.left[i]! : track.right[i]!) / Math.hypot(bx - ax, bz - az)
      return [x - (bz - az) * offset, z + (bx - ax) * offset] as const
    }
    const folded = track.points.flatMap(([x, , z], i) => {
      if (i === 0) return []
      const [px, , pz] = track.points[i - 1]!
      const backwards = [-1, 1].some((side) => {
        const [ax, az] = edge(i - 1, side)
        const [bx, bz] = edge(i, side)
        return (bx - ax) * (x - px) + (bz - az) * (z - pz) < 0
      })
      return backwards ? [i] : []
    })
    expect(folded).toEqual([])
  })

  it('has real bends banked towards the inside', () => {
    const track = main
    let inwards = 0
    let bends = 0
    const span = 12 / POINT_SPACING
    for (let i = span; i < track.points.length - span; i++) {
      const [ax, , az] = track.points[i - span]!
      const [bx, , bz] = track.points[i]!
      const [cx, , cz] = track.points[i + span]!
      const turn = Math.atan2(cz - bz, cx - bx) - Math.atan2(bz - az, bx - ax)
      const right = Math.atan2(Math.sin(turn), Math.cos(turn))
      if (Math.abs(right) < 0.4) continue
      bends++
      if (track.banks[i]! * right < 0) inwards++
    }
    // Real roads have exceptions, and a straight one has no bend to check.
    if (bends > 20) expect(inwards / bends).toBeGreaterThan(0.8)
  })

  it('is as solid as it is drawn: the ground, and the roads on it', () => {
    const { car } = start('free')
    const world = worlds.at(-1)!
    const { system } = world
    const heightBelow = (x: number, y: number, z: number) => {
      world.follow(x, z) // only what is around a car is solid
      system.OptimizeBroadPhase() // each step does it, and nothing moves here
      const hit = new jolt.CastRayClosestHitCollisionCollector()
      const ray = new jolt.RRayCast(new jolt.RVec3(x, y, z), new jolt.Vec3(0, -100, 0))
      system.GetNarrowPhaseQuery().CastRay(ray, new jolt.RayCastSettings(), hit, new jolt.BroadPhaseLayerFilter(), new jolt.ObjectLayerFilter(), new jolt.BodyFilter(), new jolt.ShapeFilter())
      return hit.HadHit() ? y - 100 * hit.mHit.mFraction : NaN
    }
    const { originX, originZ, cell, cols, rows } = data.terrain
    const wrong: string[] = []
    const compare = (what: string, [x, y, z]: [number, number, number], margin: number) => {
      const found = heightBelow(x, y + 0.5, z)
      if (!(Math.abs(found - y) < margin)) wrong.push(`${what} ${x.toFixed(1)},${z.toFixed(1)}: ${found.toFixed(2)} instead of ${y.toFixed(2)}`)
    }
    for (const track of network.tracks) {
      for (let i = 5; i < track.points.length - 5; i += 7) {
        for (const offset of [-track.left[i]! + 0.3, 0.3, track.right[i]! - 0.3]) {
          // Between two points: a ray right on the edge of two triangles can miss both.
          const [a, b] = [track.pointAt(i, offset, 0), track.pointAt(i + 1, offset, 0)]
          const spot = a.map((value, k) => value * 0.6 + b[k]! * 0.4) as [number, number, number]
          if (Math.hypot(car.x - spot[0], car.z - spot[2]) > 5) compare('road', spot, 0.25) // where two roads cross, the higher one is found
        }
      }
    }
    let checked = 0
    for (let k = 1; k < 400; k++) {
      // Far from any road, nor under a building.
      const x = originX + ((k * 0.6180339) % 1) * (cols - 2) * cell
      const z = originZ + ((k * 0.7548776) % 1) * (rows - 2) * cell
      if (network.tracks.some((track) => track.points.some(([px, , pz], i) => i % 10 === 0 && Math.hypot(px - x, pz - z) < 60))) continue
      if (data.buildings.some(({ outline }) => outline.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 60))) continue
      checked++
      compare('ground', [x, terrain.heightAt(x, z), z], 0.1)
    }
    console.info(`${id}: ${checked} spots of ground, ${wrong.length} wrong ${wrong.slice(0, 8).join(' | ')}`)
    expect(checked).toBeGreaterThan(20)
    expect(wrong).toEqual([])
  }, LONG_DRIVE)

  it('sends a car to every named place, in free mode only', () => {
    expect(data.places.length).toBeGreaterThan(1)
    const free = start('free')
    const race = start('race')
    const before = race.car.road.distance
    for (const place of data.places) {
      const [x, , z] = data.roads[place.road]!.points[place.index]!
      free.teleport(place)
      expect(Math.hypot(free.car.x - x, free.car.z - z)).toBeLessThan(3)
      race.teleport(place)
      expect(race.car.road.distance).toBe(before)
    }
  }, LONG_DRIVE)

  it('joins its roads at the same level', () => {
    const steps = network.tracks.flatMap((track) =>
      track.links.map(({ at, road, index }) => {
        const [x, y, z] = track.points[at]!
        return Math.abs(network.tracks[road]!.locate(x, z, index).height - y)
      }),
    )
    expect(Math.max(0, ...steps)).toBeLessThan(0.15)
  })

  it.each(network.tracks.map((track, i) => [i, track] as const))('lets a car follow road %i through every junction', (i, track) => {
    const race = start('free')
    race.car.placeAt(track, 5)
    let index = 5
    for (let step = 0; step < 1500 / DT && index < track.points.length - 8; step++) {
      race.step(DT, autopilot(race, track, index))
      index = track.locate(race.car.x, race.car.z, index).index
    }
    expect(index, `stuck on road ${i} at ${index} of ${track.points.length} m`).toBeGreaterThanOrEqual(track.points.length - 8)
  }, LONG_DRIVE)

  it.each(data.stages.map((stage, i) => [stage.name, i] as const))('can be driven from start to finish on the real road: %s', (name, which) => {
    const race = start('race', which)
    const { from, to, road } = data.stages[which]!
    const track = alone[which]!.main
    expect(data.roads[road]!.points[from]![1]).toBeGreaterThan(data.roads[road]!.points[to]![1] + 200) // downhill
    let closest = Infinity
    for (let i = 0; i < 1200 / DT && race.phase !== 'finished'; i++) {
      race.step(DT, race.phase === 'ready' ? FULL : autopilot(race, track, undefined, from > to ? -1 : 1))
      closest = Math.min(closest, roomLeft(race))
    }
    console.info(`${name} autopilot: ${race.time.toFixed(1)} s over ${Math.round(Math.abs(race.finishDistance - race.startDistance))} m`)
    expect(race.phase).toBe('finished')
    expect(closest).toBeGreaterThan(0)
  }, LONG_DRIVE)

  it('keeps the clock at zero until the car moves', () => {
    const race = start('race')
    race.step(DT, { ...FULL, throttle: 0 })
    expect(race).toMatchObject({ phase: 'ready', time: 0 })
  })

  it('puts the car back on the road when it gets lost', () => {
    const race = start('race')
    for (let i = 0; i < 60 / DT; i++) {
      race.step(DT, FULL) // never steers
      const { road, position } = race.car
      expect(Math.abs(road.lateral)).toBeLessThan(30)
      expect(position.y).toBeGreaterThan(road.height - 31)
    }
  }, LONG_DRIVE)

  it('turns left when steering left, and screeches with the handbrake', () => {
    const race = start('race')
    race.step(DT, FULL)
    for (let i = 0; i < 4 / DT; i++) race.step(DT, autopilot(race, main))
    const { heading } = race.car
    expect(race.car.readTyres().isLocked).toBe(false)
    for (let i = 0; i < 0.5 / DT; i++) race.step(DT, { ...FULL, steer: 1, handbrake: true })
    expect(race.car.heading).toBeGreaterThan(heading)
    expect(race.car.readTyres()).toMatchObject({ isLocked: true, slip: expect.any(Number) })
  })
})
