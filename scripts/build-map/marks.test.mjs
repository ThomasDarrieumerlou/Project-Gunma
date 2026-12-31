import { expect, it } from 'vitest'
import { groundMark } from '../../src/game/groundMarks.ts'
import { listMarks, listTurns } from './marks.mjs'

/** A road with two lanes, straight along x, or along z from `x`. */
const road = (length, { x = 0, along = 'x', lanes = 2, ...rest } = {}) => {
  const line = Array.from({ length }, (_, i) => (along === 'x' ? { x: x + i, y: 0, z: 0 } : { x, y: 0, z: i }))
  const each = (value) => line.map(() => value)
  return { line, halfWidths: each(3), carriageways: each(lanes * 2.75), lanes: each(lanes), lanesAhead: each(1), links: [], under: [], bays: [], ...rest }
}
const rules = (length, more = {}) => ({ limits: Array.from({ length }, () => null), stops: [], crossings: [], ...more })
const read = (marks) => marks.map(({ at, facing, kind }) => `${kind} ${at} ${facing}`)

it('writes 止まれ before the stop line, for those who stop', () => {
  expect(read(listMarks([road(200)], [rules(200, { stops: [{ at: 100, facing: 1 }] })], [])[0])).toEqual(['stop 98 1'])
})

it('announces a crossing both ways with two diamonds, unless it has lights', () => {
  const crossed = [rules(300, { crossings: [150] })]
  expect(read(listMarks([road(300)], crossed, [])[0])).toEqual(['crossing-ahead 105 1', 'crossing-ahead 120 1', 'crossing-ahead 180 -1', 'crossing-ahead 195 -1'])
  expect(listMarks([road(300)], crossed, [{ x: 150, z: 2 }])[0]).toEqual([])
})

it('shows on each side of a junction where the other road goes', () => {
  const main = road(200, { links: [{ at: 100, road: 1, index: 0 }] })
  const side = road(100, { x: 100, along: 'z', links: [{ at: 0, road: 0, index: 100 }] }) // to the south: on the right
  expect(listTurns([main, side], 0).map(({ facing, turns }) => [facing, turns])).toEqual([[1, 'sr'], [-1, 'sl']])
  expect(listTurns([main, side], 1).map(({ facing, turns }) => [facing, turns])).toEqual([[-1, 'lr']])
  const [marks] = listMarks([main, side], [rules(200), rules(100)], [])
  expect(marks.map(({ kind }) => kind)).toEqual(['ahead-sr', 'arrow-sr', 'arrow-sl', 'ahead-sl'])
})

it('never paints two things at the same place, nor a speed on a street of one lane', () => {
  const limits = Array.from({ length: 1200 }, () => 40)
  const [marks] = listMarks([road(1200)], [rules(1200, { limits, crossings: [60, 560, 640] })], [])
  expect(marks.filter(({ kind }) => kind === 'limit-40').length).toBeGreaterThan(3)
  for (const facing of [1, -1]) {
    const spans = marks.filter((m) => m.facing === facing).map(({ at, kind }) => [at, at - facing * groundMark(kind).length].sort((a, b) => a - b))
    spans.sort(([a], [b]) => a - b)
    spans.slice(1).forEach(([from], i) => expect(from).toBeGreaterThan(spans[i][1]))
  }
  expect(listMarks([road(1200, { lanes: 1 })], [rules(1200, { limits })], [])[0]).toEqual([])
})

/** 200 m straight, a hairpin with a radius of 15 m, 100 m straight, falling by `slope` per metre. */
const hairpin = (slope) => {
  const arc = Math.round(Math.PI * 15)
  const line = Array.from({ length: 300 + arc }, (_, i) => {
    const turn = Math.min(Math.max(0, i - 200), arc) / 15
    const [before, after] = [Math.min(i, 200), Math.max(0, i - 200 - arc)]
    return { x: before + 15 * Math.sin(turn) - after, y: -slope * i, z: 15 - 15 * Math.cos(turn) }
  })
  return { ...road(line.length), line }
}

it('paints lines closer and closer on the way to a hairpin, and red bands down it only', () => {
  const marks = (slope) => listMarks([hairpin(slope)], [rules(347)], [])[0]
  const bars = marks(0.06).filter(({ kind, facing }) => kind === 'bar' && facing === 1).map(({ at }) => at)
  expect(bars.length).toBe(11)
  const gaps = bars.slice(1).map((at, i) => at - bars[i])
  expect(gaps).toEqual([...gaps].sort((a, b) => b - a))
  const red = marks(0.06).filter(({ kind }) => kind === 'grip')
  expect(red.length).toBeGreaterThan(8)
  expect(new Set(red.map(({ facing }) => facing))).toEqual(new Set([1]))
  expect(marks(0.01).filter(({ kind }) => kind === 'grip')).toEqual([])
})
