// Water of the streams near the roads, from the official map: either both banks or a single line.
const EVERY = 2 // metres between two points of a strip
const WIDEST = 12
const THIN = 0.6 // half width of a stream drawn as a single line
const DEPTH = 0.1 // the lidar reads the bed or the surface: stay just above

const cross = (a, b) => a.x * b.z - a.z * b.x

/** Distance from `p` to the closest segment along a unit direction. */
function firstHit(p, direction, segments) {
  let best = Infinity
  for (const [a, b] of segments) {
    if (Math.min(a.x, b.x) - p.x > WIDEST || p.x - Math.max(a.x, b.x) > WIDEST) continue
    const edge = { x: b.x - a.x, z: b.z - a.z }
    const toward = { x: a.x - p.x, z: a.z - p.z }
    const size = cross(direction, edge)
    if (Math.abs(size) < 1e-9) continue
    const along = cross(toward, direction) / size
    const distance = cross(toward, edge) / size
    if (along >= 0 && along <= 1 && distance > 0.3) best = Math.min(best, distance)
  }
  return best
}

/** Points along a line, with the direction pointing to its side. */
const walk = (line) =>
  line.slice(1).flatMap((b, i) => {
    const a = line[i]
    const length = Math.hypot(b.x - a.x, b.z - a.z)
    if (!length) return []
    const side = { x: -(b.z - a.z) / length, z: (b.x - a.x) / length }
    const count = Math.ceil(length / EVERY)
    return Array.from({ length: count + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / count, z: a.z + ((b.z - a.z) * k) / count, side }))
  })

/**
 * Strips of water as lists of [x, z, x, z, height]: one side, then the other. Two banks each give the half next to them.
 * `isDry` tells where to leave the water out.
 */
export async function findStreams({ banks, streams }, heightAt, isDry) {
  const segments = banks.flatMap((line) => line.slice(1).map((point, i) => [line[i], point]))
  const strips = []
  const add = async (line, halfAt) => {
    let strip = []
    const close = () => {
      if (strip.length > 1) strips.push(strip)
      strip = []
    }
    for (const p of walk(line)) {
      const half = await halfAt(p)
      if (!half || isDry(half.from) || isDry(half.to)) close()
      else strip.push([half.from.x, half.from.z, half.to.x, half.to.z, half.height + DEPTH])
    }
    close()
  }
  for (const line of banks) {
    await add(line, async (p) => {
      const sides = await Promise.all([1, -1].map(async (sign) => {
        const direction = { x: p.side.x * sign, z: p.side.z * sign }
        const width = firstHit(p, direction, segments)
        if (width > WIDEST) return null
        const to = { x: p.x + (direction.x * width) / 2, z: p.z + (direction.z * width) / 2 }
        return { from: p, to, height: await heightAt(to.x, to.z) }
      }))
      return sides.filter(Boolean).sort((a, b) => a.height - b.height)[0] // the water is on the low side
    })
  }
  for (const line of streams) {
    await add(line, async (p) => ({
      from: { x: p.x - p.side.x * THIN, z: p.z - p.side.z * THIN },
      to: { x: p.x + p.side.x * THIN, z: p.z + p.side.z * THIN },
      height: await heightAt(p.x, p.z),
    }))
  }
  return strips
}
