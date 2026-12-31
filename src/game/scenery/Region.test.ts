import { BoxGeometry, Mesh, type Object3D } from 'three'
import { expect, it, vi } from 'vitest'
import type { World } from '../physics/World'
import type { Forest } from './forest'
import { PLOT } from './plots'
import { Region, regionSettings } from './Region'
import type { Terrain } from './terrain'

it('builds the scenery before it is needed, and frees it behind the car', () => {
  const solids = new Set<Object3D>()
  const world = {
    rails: { spots: [], raise: vi.fn(), lower: vi.fn() },
    add: (object: Object3D) => (solids.add(object), () => solids.delete(object)),
  } as unknown as World
  const forest = { *plant() { yield; return null }, bushes: () => null } as unknown as Forest
  let isLoaded = false
  const terrain = { need: () => isLoaded } as unknown as Terrain
  const built = vi.fn()
  const plots = Array.from({ length: 40 }, (_, i) => ({
    x: (i + 0.5) * PLOT, z: 1,
    build: () => {
      built(i)
      const mesh = new Mesh(new BoxGeometry())
      mesh.userData = { solid: 'wall', i }
      return [mesh]
    },
  }))
  const region = new Region({ terrain, forest, plans: [{ plots }], world, distance: 300 })
  const present = () => [...solids].map(({ userData }) => userData.i as number).sort((a, b) => a - b)

  expect(region.update(100, 1, 50)).toBe(false) // the ground is not there yet
  expect(present()).toEqual([])
  isLoaded = true
  region.settle(100, 1)
  expect(present()[0]).toBe(0)

  // Never late, however far it goes; and only what is around it stays.
  for (let x = 100; x < 30 * PLOT; x += 45) {
    while (!region.update(x, 1, 1));
    const here = Math.floor(x / PLOT)
    expect(present()).toContain(here)
  }
  const kept = present()
  expect(kept.length * PLOT).toBeLessThan(2 * (300 + regionSettings.ahead + regionSettings.margin) + 3 * PLOT)
  expect(kept[0]).toBeGreaterThan(20)
  const count = built.mock.calls.length
  region.settle(100, 1) // and back
  expect(present()[0]).toBe(0)
  expect(built.mock.calls.length).toBeGreaterThan(count)
})
