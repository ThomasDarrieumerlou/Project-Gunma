// The time attacks of a map: a road, a start and a finish, driven in whichever way goes from one to the other.
import { nearestIndex } from './road.mjs'

/**
 * `wanted`: `stages` of the map file. Without any, the whole main road is one, with the name of the map.
 * `roads`: { label, line }, the main one first. Gives what the game reads with the map, and what the menu lists.
 */
export function findStages(id, { stages: wanted, name, road, arrival }, roads, toMetres, outlineStep) {
  const all = wanted ?? [{ id, name, road, arrival }]
  const found = all.map(({ id, name, road, arrival, on = roads[0].label, start, finish }) => {
    const index = roads.findIndex(({ label }) => label === on)
    if (index < 0) throw new Error(`${id}: no road called ${on}`)
    const { line } = roads[index]
    const at = (spot, whole) => (spot ? nearestIndex(line, toMetres({ lat: spot[0], lon: spot[1] })) : whole)
    const [from, to] = [at(start, 0), at(finish, line.length - 1)]
    const [first, last] = [Math.min(from, to), Math.max(from, to)]
    const part = line.slice(first, last + 1)
    return {
      stage: { id, name, road: index, from, to },
      info: {
        id, name, road, arrival,
        length: last - first,
        startHeight: Math.round(line[from].y),
        endHeight: Math.round(line[to].y),
        outline: part.filter((_, i) => i % outlineStep === 0 || i === part.length - 1).map(({ x, z }) => [Math.round(x), Math.round(z)]),
      },
    }
  })
  const suffix = ({ name }) => (all.length > 1 ? `, ${name}` : '')
  return {
    stages: found.map(({ stage }) => stage),
    infos: found.map(({ info }) => info),
    places: found.flatMap(({ stage }) => [
      { name: `Départ du chrono${suffix(stage)}`, localName: null, road: stage.road, index: stage.from, isStageEnd: true },
      { name: `Arrivée du chrono${suffix(stage)}`, localName: null, road: stage.road, index: stage.to, isStageEnd: true },
    ]),
  }
}
