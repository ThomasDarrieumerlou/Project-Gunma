import { expect, it } from 'vitest'
import { countLanes, layLanes, officialLanes } from './lanes.mjs'

const fill = (value, length = 400) => Array(length).fill(value)
const straight = fill(0)

it('keeps the same lanes while the pavement gets wider: the shoulder takes the rest', () => {
  const halfWidths = straight.map((_, i) => 3.5 + 0.4 * Math.sin(i / 20))
  const { laneWidths, carriageways } = layLanes({ halfWidths, lanes: fill(2), curvature: straight })
  expect(new Set(laneWidths)).toEqual(new Set([2.75]))
  expect(Math.max(...carriageways) - Math.min(...carriageways)).toBeLessThan(0.01)
})

it('prefers the official width, as long as it fits', () => {
  const lay = (half) => layLanes({ halfWidths: fill(half), lanes: fill(2), curvature: straight, official: fill(2.9) }).laneWidths[200]
  expect(lay(4.5)).toBe(2.9)
  expect(lay(3)).toBe(2.75)
})

it('widens the lanes in a sharp bend', () => {
  const curvature = straight.map((_, i) => (i > 180 && i < 220 ? 1 / 20 : 0))
  const { carriageways } = layLanes({ halfWidths: fill(5), lanes: fill(2), curvature, official: fill(2.75) })
  expect(carriageways[200]).toBeGreaterThan(7.5)
  expect(carriageways[100]).toBeCloseTo(5.5)
})

it('adds a lane gradually', () => {
  const lanes = straight.map((_, i) => (i < 200 ? 2 : 3))
  const { carriageways } = layLanes({ halfWidths: fill(6), lanes, curvature: straight, official: fill(3) })
  expect(carriageways[150]).toBeCloseTo(6)
  expect(carriageways[250]).toBeCloseTo(9)
  expect(Math.max(...carriageways.slice(1).map((width, i) => width - carriageways[i]))).toBeLessThan(0.11)
})

it('ignores a short change in a guessed number of lanes', () => {
  const halfWidths = straight.map((_, i) => (i > 150 && i < 230 ? 2.2 : 3))
  expect(new Set(countLanes(fill(null), halfWidths))).toEqual(new Set([2]))
})

it('begins an extra lane where the pavement gets wide enough', () => {
  const lanes = countLanes(fill(3), straight.map((_, i) => (i < 80 || i > 350 ? 3.6 : 4.8)))
  expect([lanes[79], lanes[80], lanes[350], lanes[351]]).toEqual([2, 3, 3, 2])
})

it('reads official widths from where the name begins', () => {
  const widths = officialLanes([{ from: 0, to: 9, value: 'A' }, { from: 10, to: 399, value: 'B' }], { B: [{ length: 100, width: 2.9 }, { width: 2.75 }] })
  expect([widths[5], widths[10], widths[109], widths[110], widths[399]]).toEqual([null, 2.9, 2.9, 2.75, 2.75])
})
