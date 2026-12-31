import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { MapData } from './game/track'
import { iconStyles, listIcons, loadShown, saveShown } from './mapIcons'
import { findNearest } from './worldMap'

it.each(['haruna', 'rokko'])('gives a place on the map and a road point to every icon of %s', (id) => {
  const data = JSON.parse(readFileSync(`public/maps/${id}/track.json`, 'utf8')) as MapData
  const icons = listIcons(data, (x, z) => findNearest(data.roads, x, z, 200))
  expect(icons.filter(({ category }) => category === 'race')).toHaveLength(2 * data.stages.length)
  expect(icons.filter(({ category }) => category === 'parking')).toHaveLength(data.parkings.filter(({ isStation }) => !isStation).length)
  for (const { category, name, x, z, road, index } of icons) {
    expect(iconStyles[category]).toBeDefined()
    expect(name).toBeTruthy()
    expect(Number.isFinite(x + z)).toBe(true)
    expect(data.roads[road]!.points[index]).toBeDefined()
  }
})

it('remembers what the player shows, and survives a damaged memory', () => {
  let stored: string | null = null
  const storage = { getItem: () => stored, setItem: (_: string, value: string) => void (stored = value) }
  const shown = loadShown(storage)
  expect(shown.has('parking')).toBe(true)
  expect(shown.has('hotel')).toBe(false)
  shown.delete('parking')
  shown.add('hotel')
  saveShown(shown, storage)
  expect(loadShown(storage)).toEqual(shown)
  stored = '{broken'
  expect(loadShown(storage).has('parking')).toBe(true)
})
