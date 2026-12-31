// Takes out of a line what no road does: the small swings, left then right, that come from the noise of the measures.
import { POINT_SPACING } from '../../src/game/track.ts'

const STIFFNESS = (18 / POINT_SPACING) ** 6 // swings much shorter than 2 pi times this many metres go away
const PASSES = 25
const PULL = 3 // how much harder a point that strays too far is held, at each pass
const FIXED = 1e6

/**
 * Smoothest curve along evenly spaced values: the bend changes as little as possible, each value held by its weight.
 * Minimises sum(weight * (result - value)^2) + stiffness * sum(third difference^2).
 */
function smoothest(columns, weights, stiffness) {
  const n = weights.length
  // The matrix has 3 diagonals on each side of the main one: Cholesky, in place, row by row.
  const band = [0, 1, 2, 3].map(() => new Float64Array(n))
  weights.forEach((weight, i) => (band[0][i] = weight))
  const thirds = [-1, 3, -3, 1]
  for (let i = 0; i + 3 < n; i++) {
    for (let a = 0; a < 4; a++) for (let b = 0; b <= a; b++) band[a - b][i + a] += stiffness * thirds[a] * thirds[b]
  }
  for (let i = 0; i < n; i++) {
    for (let d = Math.min(3, i); d >= 0; d--) {
      let sum = band[d][i]
      for (let k = d + 1; k <= Math.min(3, i); k++) sum -= band[k][i] * band[k - d][i - d]
      band[d][i] = d ? sum / band[0][i - d] : Math.sqrt(sum)
    }
  }
  return columns.map((values) => {
    const result = values.map((value, i) => value * weights[i])
    for (let i = 0; i < n; i++) {
      for (let d = 1; d <= Math.min(3, i); d++) result[i] -= band[d][i] * result[i - d]
      result[i] /= band[0][i]
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let d = 1; d <= Math.min(3, n - 1 - i); d++) result[i] -= band[d][i + d] * result[i + d]
      result[i] /= band[0][i]
    }
    return result
  })
}

/** The smoothest line that stays within `tolerance` metres of this one (a number, or one per point). Its ends do not move. */
export function fairLine(line, tolerance) {
  if (line.length < 8) return line
  const allowed = line.map((_, i) => (typeof tolerance === 'number' ? tolerance : tolerance[i]))
  const weights = line.map((_, i) => (i === 0 || i === line.length - 1 ? FIXED : 1))
  const columns = [line.map((p) => p.x), line.map((p) => p.z)]
  let result = columns
  for (let pass = 0; pass < PASSES; pass++) {
    result = smoothest(columns, weights, STIFFNESS)
    let isWithin = true
    line.forEach((p, i) => {
      const gap = Math.hypot(result[0][i] - p.x, result[1][i] - p.z)
      if (gap <= allowed[i] || weights[i] >= FIXED) return
      isWithin = false
      weights[i] = Math.min(FIXED, weights[i] * Math.min(PULL, (gap / allowed[i]) ** 2 * 1.1))
    })
    if (isWithin) break
  }
  return line.map((p, i) => p.clone().set(result[0][i], p.y, result[1][i]))
}
