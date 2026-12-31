import type { MapData } from '../../track'

const BUCKET = 10 // metres
const key = (x: number, z: number) => `${Math.floor(x / BUCKET)},${Math.floor(z / BUCKET)}`

/** Metres from a spot to a segment. */
function distanceTo(x: number, z: number, [ax, az]: readonly [number, number], [bx, bz]: readonly [number, number]): number {
  const [dx, dz] = [bx - ax, bz - az]
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - ax - dx * t, z - az - dz * t)
}

/** Tells whether a spot is on a small road, `margin` metres around it included, or in a waterfall. */
export function findWays({ branches, sights }: Pick<MapData, 'branches' | 'sights'>, margin: number): (x: number, z: number) => boolean {
  const ways = [
    ...branches.map(({ points: line, width }) => ({ line, reach: width / 2 + margin })),
    ...sights.falls.map(({ points: line, width }) => ({ line: line.map(([x, , z]) => [x, z] as const), reach: width / 2 })),
  ]
  const lanes = new Map<string, { a: readonly [number, number]; b: readonly [number, number]; reach: number }[]>()
  for (const { line, reach } of ways) {
    line.slice(1).forEach((b, i) => {
      const a = line[i]!
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5) + 1
      const cells = new Set(Array.from({ length: steps + 1 }, (_, k) => k / steps).flatMap((t) =>
        [-reach, 0, reach].flatMap((dx) => [-reach, 0, reach].map((dz) => key(a[0] + (b[0] - a[0]) * t + dx, a[1] + (b[1] - a[1]) * t + dz)))))
      for (const cell of cells) lanes.set(cell, [...(lanes.get(cell) ?? []), { a, b, reach }])
    })
  }
  return (x, z) => !!lanes.get(key(x, z))?.some(({ a, b, reach }) => distanceTo(x, z, a, b) < reach)
}
