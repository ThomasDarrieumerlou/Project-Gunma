import { readFileSync } from 'node:fs'
import { Mesh, Vector3 } from 'three'
import { expect, it, test } from 'vitest'
import { soil } from './grime'
import { RoadNetwork } from './network'
import { Pavement } from './pavement'
import { createStations } from './scenery/stations'
import { bayOf, findStations, stationAt } from './stations'
import { Strain } from './strain'
import type { MapData } from './track'
import { coupe } from './vehicles/coupe'
import { stockTuning } from './vehicles/tuning'
import { isModified, readSetup, stockSetup, tyreGrip, tyreKinds } from './vehicles/setup'

test('keeps a saved car, and mends what makes no sense', () => {
  const setup = { paint: 0xa81420, finish: 'matt', lower: 0x101214, tyres: 'rain', tuning: { ...stockTuning(), engine: 'stage2' } }
  expect(readSetup(JSON.parse(JSON.stringify(setup)))).toEqual(setup)
  expect(readSetup({ paint: 'red', finish: 'toString', lower: -1, tyres: 'wood', tuning: { engine: 'toString', height: 3 } })).toEqual(stockSetup)
  for (const nothing of [null, undefined, 3, 'x', []]) expect(readSetup(nothing)).toEqual(stockSetup)
})

test('paint leaves the records alone, tyres do not', () => {
  expect(isModified(readSetup({ paint: 0, finish: 'pearl', lower: 1 }))).toBe(false)
  expect(isModified({ ...stockSetup, tyres: 'sport' })).toBe(true)
})

test('each kind of tyres is the best in its own weather', () => {
  const best = (wet: number, cover: number) => Object.values(tyreKinds).sort((a, b) => tyreGrip(b, wet, cover) - tyreGrip(a, wet, cover))[0]!.name
  expect([best(0, 0), best(1, 0), best(0.5, 1)]).toEqual(['Sport', 'Pluie', 'Neige'])
  expect(tyreGrip(tyreKinds.road, 0.7, 0.3)).toBe(1)
})

test('tyres and brakes are changed apart, and soft tyres wear faster', () => {
  const worn = (rate: number) => {
    const strain = new Strain(coupe.strain, 0.5)
    strain.tyreRate = rate
    for (let t = 0; t < 60; t++) strain.step(1, { speed: 30, cornering: 1, slide: 1, braking: 1, wet: 0 })
    return strain
  }
  const strain = worn(1)
  expect(worn(1.6).tyreWear).toBeGreaterThan(1.4 * strain.tyreWear)
  strain.renewTyres()
  expect(strain.tyreWear).toBe(0)
  expect(strain.brakeWear).toBeGreaterThan(0)
  strain.renewBrakes()
  expect(strain.brakeWear).toBe(0)
})

test('a dry road keeps the car clean, the grass does not', () => {
  const dry = { wet: 0, snow: 0, earth: 0, onGrass: false }
  expect(soil(0.2, 5000, dry)).toBeCloseTo(0.2)
  expect(soil(0, 1000, { ...dry, onGrass: true })).toBeGreaterThan(0.5)
  expect(soil(0.9, 1e6, { ...dry, wet: 1 })).toBeLessThanOrEqual(1)
})

it('has two stations by the roads of Haruna, with room for a car', () => {
  const data = JSON.parse(readFileSync('public/maps/haruna/track.json', 'utf8')) as MapData
  const pavement = new Pavement(data.pavement)
  const network = new RoadNetwork(data.roads, pavement)
  const stations = findStations(data.parkings, pavement)
  expect(stations.map(({ name }) => name)).toEqual(['Station du lac', "Station d'Ikaho"])
  const solids = createStations(stations).children.filter((mesh): mesh is Mesh => mesh instanceof Mesh && mesh.userData.solid === 'wall')
  const { length, width } = coupe.dimensions
  for (const station of stations) {
    for (const facing of [0, Math.PI]) {
      const { at, heading, towardsRoad } = bayOf(station, facing)
      expect(stationAt(stations, at)).toBe(station)
      expect(Math.cos(heading - facing) + 1e-9).toBeGreaterThanOrEqual(0)
      // Off the lanes, on flat asphalt, and the road is on the side it says.
      const road = network.nearest(at.x, at.z)
      expect(Math.abs(road.lateral)).toBeGreaterThan(road.track.carriageways[road.index]! / 2 + width / 2)
      expect(pavement.groundAt(at.x, at.z)).not.toBeNull()
      const [x, , z] = road.track.points[road.index]!
      expect(new Vector3(x - at.x, 0, z - at.z).dot(towardsRoad)).toBeGreaterThan(3)
      // Nothing solid under the roof where the car stands.
      const [ahead, right] = [new Vector3(-Math.sin(heading), 0, -Math.cos(heading)), new Vector3(Math.cos(heading), 0, -Math.sin(heading))]
      for (const { geometry } of solids) {
        const position = geometry.getAttribute('position')
        for (let i = 0; i < position.count; i++) {
          const corner = new Vector3().fromBufferAttribute(position, i).sub(at)
          const isInCar = Math.abs(corner.dot(ahead)) < length / 2 + 0.3 && Math.abs(corner.dot(right)) < width / 2 + 0.3 && corner.y < 3 && corner.y > 0.2
          expect(isInCar).toBe(false)
        }
      }
    }
  }
  expect(stationAt(stations, new Vector3(...network.main.points[100]!))).toBeNull()
})
