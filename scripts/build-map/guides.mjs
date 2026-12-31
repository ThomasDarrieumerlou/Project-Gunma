// The blue direction signs. No open data gives them: what they say comes from the roads of the game, where they stand from the Japanese
// standard, https://www.mlit.go.jp/road/sign/kijyun/pdf/20150416hyoushikisetti.pdf
import { POINT_SPACING } from '../../src/game/track.ts'

const SAME_JUNCTION = 30 // points
const LOOK = 25 // points over which the direction of a road is read
const AHEAD = Math.PI / 4 // radians: a smaller turn goes straight on
const MAJOR = 3000 // metres from which a road without a number is announced too
const BEFORE = 100 // metres from a sign to its junction: 150 at most
const CLOSEST = 40 // less, and there is no time to read
const AFTER = 130 // metres from a junction to the distances
const AGAIN = 5000 // metres to the same distances again
const ALONE = 400 // metres of road ahead for which distances are worth a sign
const PLACES = { guide: 2, distance: 3 } // most names per direction

const numberOf = (road, index) => {
  const name = road.names.findLast(({ from }) => from <= index)?.value ?? ''
  return Number(/^Route (\d+)/.exec(name)?.[1]) || null
}
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle))

/** Metres from any junction of the roads to a destination: `distanceTo[k](road, index)`. */
function measure(roads, destinations) {
  const stops = roads.map(({ line, links }, road) =>
    [...new Set([0, line.length - 1, ...links.map(({ at }) => at), ...destinations.flatMap(({ ends }) => ends.filter((end) => end.road === road).map(({ index }) => index))])].sort((a, b) => a - b))
  const key = (road, index) => `${road},${index}`
  const next = new Map(stops.flatMap((list, road) => list.map((index) => [key(road, index), []])))
  const join = (a, b, length) => {
    next.get(a).push([b, length])
    next.get(b).push([a, length])
  }
  stops.forEach((list, road) => {
    list.slice(1).forEach((index, i) => join(key(road, list[i]), key(road, index), (index - list[i]) * POINT_SPACING))
    for (const { at, road: other, index } of roads[road].links) if (next.has(key(other, index))) join(key(road, at), key(other, index), 0)
  })
  const distances = destinations.map(({ ends }) => {
    const best = new Map(ends.map(({ road, index, beyond = 0 }) => [key(road, index), beyond]))
    const open = new Set(best.keys())
    while (open.size) {
      const at = [...open].reduce((a, b) => (best.get(b) < best.get(a) ? b : a))
      open.delete(at)
      for (const [to, length] of next.get(at)) {
        if (best.get(at) + length >= (best.get(to) ?? Infinity)) continue
        best.set(to, best.get(at) + length)
        open.add(to)
      }
    }
    return best
  })
  /** Metres to each destination for a car that leaves `index` one way, 1 or -1, without turning round. */
  return (road, index, way) => {
    const stop = way > 0 ? stops[road].find((s) => s > index + 5) : stops[road].findLast((s) => s < index - 5)
    return distances.map((best) => (stop === undefined ? Infinity : Math.abs(stop - index) * POINT_SPACING + (best.get(key(road, stop)) ?? Infinity)))
  }
}

/** Every way out of the junction around `at`, as { road, index, way, isOwn }. */
function waysOut(roads, road, at) {
  const ways = [1, -1].map((way) => ({ road, index: at, way, isOwn: true }))
  for (const link of roads[road].links) {
    if (Math.abs(link.at - at) > SAME_JUNCTION) continue
    if (ways.some((w) => w.road === link.road && Math.abs(w.index - link.index) <= SAME_JUNCTION)) continue
    ways.push(...[1, -1].map((way) => ({ road: link.road, index: link.index, way, isOwn: false })))
  }
  return ways.filter(({ road: r, index, way }) => roads[r].line[index + way * LOOK])
}

/**
 * The signs a map deserves, before looking for room: { road, at, facing, route, arms } before a junction, { road, at, facing, route, places }
 * after it. An arm is { turn, route, places: [{ name, latin }] }; the places of the others have `km`. `destinations`, the most important
 * first: { name, latin, ends: [{ road, index, beyond }] }: each way to it out of the game, `beyond` being the metres left from there.
 */
export function listGuides(roads, destinations) {
  const lengthsFrom = measure(roads, destinations)
  const isMajor = (road, index) => numberOf(roads[road], index) !== null || roads[road].line.length * POINT_SPACING > MAJOR
  const heading = ({ line }, index, way) => {
    const [a, b] = [line[index], line[index + way * LOOK]]
    return Math.atan2(b.z - a.z, b.x - a.x)
  }
  const named = ({ name, latin }) => ({ name, latin })
  const guides = []

  roads.forEach((data, road) => {
    const { line, links } = data
    const junctions = links.map(({ at }) => at).sort((a, b) => a - b).filter((at, i, all) => i === 0 || at - all[i - 1] > SAME_JUNCTION)
      .filter((at) => isMajor(road, at) && links.some((l) => Math.abs(l.at - at) <= SAME_JUNCTION && l.road !== road && isMajor(l.road, l.index)))

    for (const at of junctions) {
      for (const facing of [1, -1]) {
        const back = line[at - facing * LOOK]
        if (!back) continue
        const own = Math.atan2(line[at].z - back.z, line[at].x - back.x)
        const ways = waysOut(roads, road, at)
        const lengths = ways.map((w) => lengthsFrom(w.road, w.index, w.way))
        // Each place is shown by its shortest way only, and not at all when it is behind.
        const found = destinations.map((_, k) => lengths.reduce((best, own, i) => (own[k] < lengths[best][k] ? i : best), 0))
        const arms = ways.flatMap((w, i) => {
          if (w.isOwn && w.way !== facing) return []
          const route = numberOf(roads[w.road], w.index + w.way * LOOK)
          const places = destinations.filter((_, k) => found[k] === i && lengths[i][k] < Infinity).slice(0, PLACES.guide).map(named)
          return places.length ? [{ angle: wrap(heading(roads[w.road], w.index, w.way) - own), route, places }] : []
        }).sort((a, b) => Math.abs(a.angle) - Math.abs(b.angle))
        const shown = {}
        for (const { angle, ...arm } of arms) {
          const turn = Math.abs(angle) < AHEAD && !shown.ahead ? 'ahead' : angle < 0 ? 'left' : 'right' // x east, z south
          shown[turn] ??= { turn, ...arm }
        }
        const before = junctions.filter((j) => (at - j) * facing > 0).map((j) => Math.abs(at - j) * POINT_SPACING)
        const room = Math.min(BEFORE, Math.min(...before, (facing > 0 ? at : line.length - 1 - at) * POINT_SPACING) - CLOSEST)
        if (Object.keys(shown).length < 2 || room < CLOSEST) continue
        guides.push({
          road, at: at - (facing * room) / POINT_SPACING, facing, route: numberOf(data, at - facing * LOOK),
          arms: ['left', 'ahead', 'right'].flatMap((turn) => shown[turn] ?? []),
        })
      }
    }

    for (const facing of [1, -1]) {
      const [first, last] = facing > 0 ? [0, line.length - 1] : [line.length - 1, 0]
      const starts = [...new Set([first, ...(facing > 0 ? junctions : junctions.toReversed())])]
      starts.forEach((start, i) => {
        if (!isMajor(road, start)) return
        const end = starts[i + 1] ?? last
        const room = Math.abs(end - start) * POINT_SPACING
        if (room < ALONE) return
        for (let d = AFTER; d < room - ALONE / 2; d += AGAIN) {
          const at = start + (facing * d) / POINT_SPACING
          const [ahead, behind] = [lengthsFrom(road, at, facing), lengthsFrom(road, at, -facing)]
          const places = destinations
            .flatMap((place, k) => (ahead[k] < behind[k] && ahead[k] >= 1000 ? [{ ...named(place), km: Math.round(ahead[k] / 1000) }] : []))
            .slice(0, PLACES.distance)
            .sort((a, b) => a.km - b.km)
          if (places.length) guides.push({ road, at, facing, route: numberOf(data, at), places })
        }
      })
    }
  })
  return guides
}
