import { expect, test } from 'vitest'
import { chooseKinds, listDelineators } from './rails.mjs'

const line = Array.from({ length: 400 }, (_, i) => ({ x: 0, y: 0, z: -i }))
const flat = line.map(() => [0, 0, 0])
const road = { line, tunnels: [], verges: { left: flat, right: flat } }
const rail = (from, to, reason, side = 1) => ({ from, to, side, inner: false, reason })
const inland = { isShore: () => false }

test('the kind of a rail follows the place', () => {
  const rails = [rail(0, 99, 'mapped'), rail(100, 139, 'bridge'), rail(140, 399, 'drop')]
  const town = [{ from: 300, to: 399, side: 1, isTown: true }]
  const kinds = chooseKinds({ ...road, rails }, town, inland, [{ from: 0, to: 40, side: 1, rail: 'concrete' }])
  expect(kinds.map(({ from, to, kind }) => [from, to, kind])).toEqual([
    [0, 40, 'concrete'], [41, 99, 'beam'], [100, 139, 'parapet'], [140, 299, 'cable'], [300, 399, 'pipe'],
  ])
})

test('concrete holds the outside of a hairpin above a big drop', () => {
  const bend = Array.from({ length: 60 }, (_, i) => ({ x: 15 * Math.sin(i / 15), y: 0, z: -15 * (1 - Math.cos(i / 15)) }))
  const deep = bend.map(() => [-1, -4, -6])
  const on = (side) => chooseKinds({ line: bend, rails: [rail(0, 59, 'drop', side)], verges: { left: deep, right: deep } }, [], inland)
  expect([on(-1), on(1)].map((rails) => rails.map(({ kind }) => kind))).toContainEqual(['concrete'])
  expect([on(-1), on(1)].map((rails) => rails.map(({ kind }) => kind))).toContainEqual(['beam'])
})

test('delineators stand outside tight bends only, without a rail nor a town', () => {
  const bend = Array.from({ length: 60 }, (_, i) => ({ x: 20 * Math.sin(i / 20), y: 0, z: -20 * (1 - Math.cos(i / 20)) }))
  const level = bend.map(() => [0, 0, 0])
  const on = (line, more = {}, towns = []) => listDelineators({ line, tunnels: [], rails: [], verges: { left: line.map(() => [0]), right: line.map(() => [0]) }, ...more }, towns)
  expect(on(line)).toEqual([]) // straight
  const found = on(bend)
  expect(found.length).toBeGreaterThan(0)
  expect(found.length).toBeLessThan(4)
  const [{ side }] = found
  expect(found.every((post) => post.side === side)).toBe(true)
  expect(on(bend, { rails: [rail(0, 59, 'drop', side)] })).toEqual([])
  expect(on(bend, {}, [{ from: 0, to: 59, side, isTown: true }])).toEqual([])
  const wall = level.map(() => [0.5, 2, 3])
  expect(on(bend, { verges: { left: wall, right: wall } })).toEqual([])
})
