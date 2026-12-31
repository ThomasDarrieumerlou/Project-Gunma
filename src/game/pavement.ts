import type { PavementData } from './track'

const BLOCK = 4 // metres: no triangle goes over the side of such a square, as in scripts/build-map

/** Height of the ground at a spot, and its rise per metre towards the east and the south. */
export interface Ground {
  height: number
  east: number
  south: number
}

/** Everything paved beside the roads: corners of junctions, car parks and the ways into them. */
export class Pavement {
  private readonly blocks = new Map<string, number[]>()

  constructor({ tiles }: Pick<PavementData, 'tiles'> = { tiles: [] }) {
    for (const { points, triangles } of tiles) {
      for (let i = 0; i < triangles.length; i += 3) {
        const [a, b, c] = [points[triangles[i]!]!, points[triangles[i + 1]!]!, points[triangles[i + 2]!]!]
        const key = blockAt((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3)
        const known = this.blocks.get(key)
        if (known) known.push(...a, ...b, ...c)
        else this.blocks.set(key, [...a, ...b, ...c])
      }
    }
  }

  /** Null where there is none. */
  groundAt(x: number, z: number): Ground | null {
    const corners = this.blocks.get(blockAt(x, z))
    if (!corners) return null
    for (let i = 0; i < corners.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = corners.slice(i, i + 9) as [number, number, number, number, number, number, number, number, number]
      const size = (bx - ax) * (cz - az) - (cx - ax) * (bz - az)
      if (!size) continue
      const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / size
      const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / size
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue
      return {
        height: ay + u * (by - ay) + v * (cy - ay),
        east: ((by - ay) * (cz - az) - (cy - ay) * (bz - az)) / size,
        south: ((cy - ay) * (bx - ax) - (by - ay) * (cx - ax)) / size,
      }
    }
    return null
  }
}

const blockAt = (x: number, z: number) => `${Math.floor(x / BLOCK)},${Math.floor(z / BLOCK)}`
