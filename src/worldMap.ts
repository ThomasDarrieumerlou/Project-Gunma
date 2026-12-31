import type { Place, RoadData } from './game/track'

/** Without case or accents, so that "col" finds "Col" and "telepherique" finds "Téléphérique". */
const simplify = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Whether every word typed appears in one of the names of the place. */
export function matches({ name, localName }: Place, search: string): boolean {
  const names = simplify(`${name} ${localName ?? ''}`)
  return simplify(search).split(/\s+/).every((word) => names.includes(word))
}

/** The road point closest to a spot, or null when none is within `reach` metres. */
export function findNearest(roads: Pick<RoadData, 'points'>[], x: number, z: number, reach: number): Pick<Place, 'road' | 'index'> | null {
  let best = null
  let closest = reach
  for (const [road, { points }] of roads.entries()) {
    for (const [index, [px, , pz]] of points.entries()) {
      const gap = Math.hypot(px - x, pz - z)
      if (gap > closest) continue
      closest = gap
      best = { road, index }
    }
  }
  return best
}

/** A symbol of the map, in pixels: its centre, its radius, and the length of the name on its right. */
export interface Mark {
  x: number
  y: number
  radius: number
  label: number
}
export type MarkSize = 'full' | 'icon' | 'dot'

const LABEL_HEIGHT = 16

/** What each mark can show without covering another. The most important ones come first. */
export function declutter(marks: Mark[]): MarkSize[] {
  const taken: [left: number, top: number, right: number, bottom: number][] = []
  const isFree = (left: number, top: number, right: number, bottom: number) =>
    taken.every((box) => box[0] >= right || box[2] <= left || box[1] >= bottom || box[3] <= top)
  return marks.map(({ x, y, radius, label }) => {
    if (!isFree(x - radius, y - radius, x + radius, y + radius)) return 'dot'
    const name = [x + radius, y - LABEL_HEIGHT / 2, x + radius + label, y + LABEL_HEIGHT / 2] as const
    const hasRoom = isFree(...name)
    taken.push([x - radius, y - radius, x + radius, y + radius])
    if (!hasRoom) return 'icon'
    taken.push([...name])
    return 'full'
  })
}

/** Points of a line without those that change its shape by less than `gap` metres. */
export function thin(points: readonly (readonly [x: number, y: number, z: number])[], gap: number): [x: number, z: number][] {
  const kept = new Uint8Array(points.length)
  kept[0] = kept[points.length - 1] = 1
  const parts: [number, number][] = [[0, points.length - 1]]
  for (let part = parts.pop(); part; part = parts.pop()) {
    const [from, to] = part
    const [ax, , az] = points[from]!
    const [dx, dz] = [points[to]![0] - ax, points[to]![2] - az]
    const length = Math.hypot(dx, dz)
    let [worst, at] = [gap, -1]
    for (let i = from + 1; i < to; i++) {
      const [x, z] = [points[i]![0] - ax, points[i]![2] - az]
      const off = length ? Math.abs(x * dz - z * dx) / length : Math.hypot(x, z)
      if (off > worst) [worst, at] = [off, i]
    }
    if (at < 0) continue
    kept[at] = 1
    parts.push([from, at], [at, to])
  }
  return points.filter((_, i) => kept[i]).map(([x, , z]) => [x, z])
}
