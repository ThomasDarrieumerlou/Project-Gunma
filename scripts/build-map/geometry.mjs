import { CatmullRomCurve3, Vector3 } from 'three'
// Node runs TypeScript directly: the game stays the only owner of this value.
import { POINT_SPACING } from '../../src/game/track.ts'

export function smooth(values, sigma) {
  const reach = Math.ceil(sigma * 3)
  return values.map((_, i) => {
    let sum = 0
    let weight = 0
    for (let j = Math.max(0, i - reach); j <= Math.min(values.length - 1, i + reach); j++) {
      const w = Math.exp(-((j - i) ** 2) / (2 * sigma ** 2))
      sum += values[j] * w
      weight += w
    }
    return sum / weight
  })
}

export const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]

/** Median of the known values around each point: fills the gaps and drops isolated misreads. */
export function medianFilter(values, reach) {
  const fallback = median(values.filter(Number.isFinite))
  return values.map((_, i) => {
    const near = values.slice(Math.max(0, i - reach), i + reach + 1).filter(Number.isFinite)
    return near.length ? median(near) : fallback
  })
}

/** Fills each unknown stretch with a straight line between the known values around it. */
export function bridge(values) {
  const known = values.flatMap((value, i) => (Number.isFinite(value) ? [i] : []))
  if (!known.length) return values
  let next = 0
  return values.map((value, i) => {
    while (next < known.length && known[next] < i) next++
    const after = known[Math.min(next, known.length - 1)]
    const before = known[Math.max(0, after === i ? next : next - 1)]
    if (after <= before) return values[before]
    return values[before] + ((values[after] - values[before]) * (i - before)) / (after - before)
  })
}

/** At each point, 1 / radius (per metre) of the tightest bend nearby, measured over `reach` points each way. */
export function curvatures(line, reach = 8 / POINT_SPACING) {
  const local = line.map((p, i) => {
    const before = p.clone().sub(line[Math.max(0, i - reach)])
    const after = line[Math.min(line.length - 1, i + reach)].clone().sub(p)
    return before.lengthSq() && after.lengthSq() ? before.setY(0).angleTo(after.setY(0)) / after.length() : 0
  })
  return local.map((_, i) => Math.max(...local.slice(Math.max(0, i - 2 * reach), i + 2 * reach + 1)))
}

/** At each point, 1 / radius (per metre) of its bend, positive to the right, measured over `reach` points each way. */
export const signedCurvatures = (line, reach = 8 / POINT_SPACING) =>
  line.map((p, i) => {
    const [a, b] = [line[Math.max(0, i - reach)], line[Math.min(line.length - 1, i + reach)]]
    const [ax, az, bx, bz] = [p.x - a.x, p.z - a.z, b.x - p.x, b.z - p.z]
    const length = Math.hypot(bx, bz)
    return length ? Math.atan2(ax * bz - az * bx, ax * bx + az * bz) / length : 0
  })

/** Unit vectors pointing right of the line. */
export const rightsOf = (line) =>
  line.map((_, i) => {
    const ahead = line[Math.min(line.length - 1, i + 1)].clone().sub(line[Math.max(0, i - 1)]).setY(0).normalize()
    return new Vector3(-ahead.z, 0, ahead.x)
  })

/** Evenly spaced points on a smooth curve. The count is a multiple of 4, the spacing of trees and posts. */
export function resample(points) {
  const curve = new CatmullRomCurve3(points, false, 'centripetal')
  curve.arcLengthDivisions = 40_000
  return curve.getSpacedPoints(4 * Math.round(curve.getLength() / POINT_SPACING / 4))
}

const LONG = 30 // between two nodes this far apart, the source means a straight road
const CORNER = 12
const RODS = [3, 1.5, 1] // metres between two points of the line while its hairpins open: far apart first, it takes less time

/**
 * The road through the nodes of a map. A smooth curve alone swings metres away from long straights:
 * extra points hold it there, and leave it only the corners to round.
 */
export function drawRoute(nodes) {
  return resample(nodes.flatMap((node, i) => {
    const next = nodes[i + 1]
    const length = next?.distanceTo(node) ?? 0
    return length > LONG ? [node, node.clone().lerp(next, CORNER / length), next.clone().lerp(node, CORNER / length)] : [node]
  }))
}

/** Relaxes only the bends tighter than `minRadius`, which the source draws too angular for a real road. */
export function easeTightBends(line, minRadius) {
  const points = line.map((p) => p.clone())
  for (let pass = 0; pass < 500; pass++) {
    const tight = new Set()
    for (let i = 1; i < points.length - 1; i++) {
      const before = points[i].clone().sub(points[i - 1])
      const after = points[i + 1].clone().sub(points[i])
      if (before.angleTo(after) <= after.length() / minRadius) continue
      for (let j = Math.max(1, i - 6); j <= Math.min(points.length - 2, i + 6); j++) tight.add(j)
    }
    if (!tight.size) return resample(points)
    const middles = [...tight].map((i) => [i, points[i - 1].clone().add(points[i + 1]).multiplyScalar(0.5)])
    for (const [i, middle] of middles) points[i].lerp(middle, 0.5)
  }
  return resample(RODS.reduce((points, spacing) => openBends(points, minRadius, spacing), line))
}

/**
 * Hairpins with both sides closer than twice the radius: cutting the corner never opens them. Bends the line like a rod
 * instead, that widens before the tip and stays where it is on average.
 */
function openBends(line, minRadius, spacing) {
  const curve = new CatmullRomCurve3(line, false, 'centripetal')
  curve.arcLengthDivisions = 40_000
  const last = Math.round(curve.getLength() / spacing)
  const points = curve.getSpacedPoints(last)
  const step = curve.getLength() / last
  const push = new Vector3()
  const move = (i, share) => i > 0 && i < last && points[i].addScaledVector(push, share)
  const allowed = step ** 2 / (2 * minRadius * 1.1) // a little wider: the curve drawn through these points is not as even
  for (let pass = 0; pass < 20_000; pass++) {
    let worst = 0
    for (let i = 1; i < last; i++) {
      const [a, b, c] = [points[i - 1], points[i], points[i + 1]]
      const bend = push.addVectors(a, c).multiplyScalar(0.5).sub(b).length()
      if (bend <= allowed) continue
      worst = Math.max(worst, bend / allowed)
      push.multiplyScalar(1 - allowed / bend)
      move(i, 0.5)
      move(i - 1, -0.25)
      move(i + 1, -0.25)
    }
    if (worst < 1.03) return points
    // The points keep their distance.
    for (let i = 0; i < last; i++) {
      const gap = push.subVectors(points[i + 1], points[i]).length()
      push.multiplyScalar((gap - step) / gap)
      move(i, 0.5)
      move(i + 1, -0.5)
    }
  }
  throw new Error(`Some bends cannot be eased to a ${minRadius} m radius`)
}

/** Flat metres around a point: x = east, z = south. Accurate to centimetres over a few kilometres. */
export function createProjection(origin) {
  const latitude = (origin.lat * Math.PI) / 180
  const metresPerLat = 111_132.95 - 559.85 * Math.cos(2 * latitude)
  const metresPerLon = 111_412.88 * Math.cos(latitude) - 93.5 * Math.cos(3 * latitude)
  return {
    projection: { lat: origin.lat, lon: origin.lon, metresPerLat, metresPerLon },
    toMetres: ({ lat, lon }) => new Vector3((lon - origin.lon) * metresPerLon, 0, (origin.lat - lat) * metresPerLat),
    toDegrees: (x, z) => [origin.lat - z / metresPerLat, origin.lon + x / metresPerLon],
  }
}

/** Gives to a run of less than `shortest` items the value of the one before it, or after it at the start of the road. */
export function dropShort(values, shortest) {
  let start = 0
  for (let i = 1; i <= values.length; i++) {
    if (i < values.length && values[i] === values[start]) continue
    if (i - start < shortest && i - start < values.length) values.fill(start ? values[start - 1] : values[i], start, i)
    start = i
  }
  return values
}
