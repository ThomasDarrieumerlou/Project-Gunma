import { expect, test } from 'vitest'
import { garageRooms, isRoom, parents, spotsOf, type HomeView, type SpotId } from './views'

/** Where a press leads. The two things on the seat start a game instead. */
const leadsTo = (spot: SpotId): HomeView | null => (spot === 'car' ? 'gps' : spot === 'race' || spot === 'free' ? null : spot)

test('every place has a way back to the station', () => {
  for (const view of Object.keys(parents) as HomeView[]) {
    let [at, steps]: [HomeView, number] = [view, 0]
    while (parents[at] && steps++ < 10) at = parents[at]!
    expect([view, at]).toEqual([view, 'station'])
  }
})

test('everything that can be pressed leads one step further, and nothing is out of reach', () => {
  const reached = new Set<HomeView>(['station', 'seat']) // the satnav leads to the seat
  for (const [view, spots] of Object.entries(spotsOf) as [HomeView, SpotId[]][]) {
    for (const next of spots.map(leadsTo)) {
      if (!next) continue
      expect(parents[next]).toBe(view)
      reached.add(next)
    }
  }
  expect([...reached].sort()).toEqual(Object.keys(parents).sort())
  expect(Object.keys(garageRooms).every((room) => isRoom(room as HomeView))).toBe(true)
  expect(isRoom('shop')).toBe(false)
})
