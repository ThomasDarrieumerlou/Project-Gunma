// Checks a finished road against the raw relief.
const TOLERANCE = 0.5 // metres
const TRACK = 2.5 // checked this far on each side of the centre, or up to the edge

/**
 * Share of the road whose surface is the real ground, across its width. Bridges, tunnels, guessed heights and
 * those from points far apart do not count: null when nothing is left.
 */
export async function surfaceFit({ line, rights, halfWidths, banks, isHidden, isGuessed, isCoarse = [] }, heightAt) {
  const checks = await Promise.all(line.map(async (p, i) => {
    if (isHidden[i] || isGuessed[i] || isCoarse[i]) return null
    const reach = Math.min(TRACK, halfWidths[i] - 0.3)
    const gaps = await Promise.all([-1, -0.5, 0, 0.5, 1].map(async (part) => {
      const d = part * reach
      return Math.abs((await heightAt(p.x + rights[i].x * d, p.z + rights[i].z * d)) - p.y - d * banks[i])
    }))
    return Math.max(...gaps) <= TOLERANCE
  }))
  const seen = checks.filter((check) => check !== null)
  return seen.length ? seen.filter(Boolean).length / seen.length : null
}
