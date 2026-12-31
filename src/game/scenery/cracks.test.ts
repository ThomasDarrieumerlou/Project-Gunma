import { expect, it } from 'vitest'
import { createCracks, noiseAt } from './surfaces'

it('draws thin cracks that repeat without a seam', () => {
  const size = 512
  noiseAt(0, 0)
  const data = createCracks(size).image.data as Uint8Array
  for (const channel of [0, 1]) {
    const at = (x: number, y: number) => data[4 * (((y + size) % size) * size + ((x + size) % size)) + channel]!
    let [dark, seam, inside] = [0, 0, 0]
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) dark += at(x, y) / 255
      seam += Math.abs(at(0, y) - at(-1, y))
      inside += Math.abs(at(size / 2, y) - at(size / 2 - 1, y))
    }
    expect(dark / size ** 2).toBeGreaterThan(0.005)
    expect(dark / size ** 2).toBeLessThan(0.15)
    expect(seam).toBeLessThan(3 * inside + 255 * 4)
  }
})
