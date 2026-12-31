import { expect, it } from 'vitest'
import { findStages } from './stages.mjs'

const line = (x) => Array.from({ length: 101 }, (_, i) => ({ x, y: i, z: i }))
const roads = [{ label: 'A', line: line(0) }, { label: 'B', line: line(500) }]
const toMetres = ({ lat, lon }) => ({ x: lon, z: lat })

it('takes the whole main road by default, and drives a road backwards when the finish comes first', () => {
  const labels = { name: 'Map', road: 'Route 1', arrival: 'Town' }
  expect(findStages('map', labels, roads, toMetres, 60).stages).toEqual([{ id: 'map', name: 'Map', road: 0, from: 0, to: 100 }])
  const stages = [{ id: 'down', name: 'Down', on: 'B', start: [90, 500], finish: [10, 500] }]
  const { stages: [stage], infos: [info], places } = findStages('map', { ...labels, stages }, roads, toMetres, 60)
  expect(stage).toMatchObject({ road: 1, from: 90, to: 10 })
  expect(info).toMatchObject({ length: 80, startHeight: 90, endHeight: 10, outline: [[500, 10], [500, 70], [500, 90]] })
  expect(places.map(({ index }) => index)).toEqual([90, 10])
  expect(() => findStages('map', { stages: [{ on: 'C' }] }, roads, toMetres, 60)).toThrow('C')
})
