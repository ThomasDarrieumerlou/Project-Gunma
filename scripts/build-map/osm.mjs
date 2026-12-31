// The route itself: OpenStreetMap, available for any country.
import { createHash } from 'node:crypto'
import { download } from './download.mjs'

export const credit = { label: '© OpenStreetMap', url: 'https://www.openstreetmap.org/copyright' }

const MAX_LANES = 8
const LEGAL_CLEARANCE = 4.5 // metres that ordinary Japanese roads must leave free

/**
 * Everything the map file asks for: { roads: [{ label, route, traces, roadside }], buildings, lakes, lots, ways }. The main road comes first.
 * With `ref`, a single numbered road. With `nodes` and `roads`, a network, with its buildings and lakes.
 */
export async function loadMap(query) {
  if (query.ref) {
    const [route, roadside] = [await loadRoute(query), await loadRoadside(query)]
    return { roads: [{ label: `Route ${query.ref}`, route, roadside }], buildings: null, lakes: [], lots: [], ways: [] }
  }
  const elements = await askAround(query.bbox, (bbox) =>
    `[out:json][timeout:120][bbox:${bbox}];(way["highway"~"^(${[...DRIVABLE].join('|')})$"];` +
      `nwr["amenity"="parking"];nwr["highway"~"^(${[...STOPS].join('|')})$"];way["barrier"~"^(guard_rail|jersey_barrier)$"];` +
      `way["building"];nwr["natural"="water"]["water"~"^(lake|reservoir|pond)$"];nwr["natural"="water"][!"water"];);out geom;`,
  )
  const ways = elements.filter(({ type, tags }) => type === 'way' && DRIVABLE.has(tags.highway))
  const { stops, rails } = findRoadside(elements)
  const roads = [query, ...query.roads].map(({ label, nodes, traces, laneWidths }) => {
    const route = findRoute(ways, nodes, query.tunnels)
    const inside = new Set(route.map(({ node }) => node))
    const used = new Set(route.map(({ way }) => way))
    const others = ways.filter(({ id, tags }) => !used.has(id) && !MINOR_WAYS.has(tags.highway))
    const junctions = others.flatMap(({ nodes: ids, geometry }) => geometry.filter((_, i) => inside.has(ids[i])))
    return { label, route, traces, laneWidths, roadside: { junctions, stops, rails } }
  })
  const driven = new Set(roads.flatMap(({ route }) => route.map(({ way }) => way)))
  return {
    roads,
    /** Car parks. Without an outline when only a point is mapped. */
    lots: elements
      .filter(({ type, tags }) => type !== 'relation' && tags.amenity === 'parking')
      .map(({ id, geometry, tags }) => ({
        id,
        name: tags.name ?? null,
        capacity: Number(tags.capacity) || null,
        outline: geometry ? geometry.slice(0, -1) : null,
      })),
    /** Ways that are not a road of the game, but may lead to a car park. */
    ways: ways.filter(({ id }) => !driven.has(id)).map(({ nodes, geometry }) => geometry.map((p, i) => ({ ...p, id: nodes[i] }))),
    buildings: elements
      .filter(({ type, tags }) => type === 'way' && tags.building)
      .map(({ geometry, tags }) => ({ outline: geometry, levels: Number(tags['building:levels']) || null })),
    // Shorelines as loose lines: enough to tell the inside from the outside.
    lakes: elements
      .filter(({ tags }) => tags.natural === 'water')
      .map(({ geometry, members }) => (members ? members.filter((m) => m.geometry).map((m) => m.geometry) : [geometry])),
  }
}

/**
 * Points from start to end. Each carries its node, its way, the lanes (null when unknown), bridge and tunnel of the segment leading to it.
 * `lanesAhead` counts the lanes going from start to end, null when the source does not say.
 * `tunnels` gives known sizes by OpenStreetMap way, for example { "197660765": { "width": 7 } }.
 */
export async function loadRoute({ ref, bbox, nodes, tunnels }) {
  return findRoute(await ask(`[out:json][timeout:60];${roadQuery(ref, bbox)};out geom;`), nodes, tunnels)
}

/** What touches the road: `junctions` with other roads, `stops` (car parks, bus stops, rest areas) and guard `rails`. */
export async function loadRoadside({ ref, bbox }) {
  const elements = await ask(
    `[out:json][timeout:90];${roadQuery(ref, bbox)}->.road;node(w.road)->.nodes;(way(bn.nodes)["highway"];` +
      `nwr(around.road:30)["amenity"="parking"];nwr(around.road:20)["highway"~"^(bus_stop|rest_area|passing_place)$"];` +
      `way(around.road:25)["barrier"~"^(guard_rail|jersey_barrier)$"];);out geom;`,
  )
  const isRoute = ({ tags }) => tags.ref?.split(';').includes(ref)
  const roads = elements.filter(({ tags }) => tags.highway && !tags.barrier && !MINOR_WAYS.has(tags.highway))
  const onRoute = new Set(roads.filter(isRoute).flatMap(({ nodes }) => nodes))
  const junctions = roads
    .filter((way) => way.nodes && !isRoute(way))
    .flatMap(({ nodes, geometry }) => geometry.filter((_, i) => onRoute.has(nodes[i])))
  return { junctions, ...findRoadside(elements) }
}

function findRoadside(elements) {
  const stops = elements
    .filter(({ tags }) => tags.amenity === 'parking' || STOPS.has(tags.highway))
    .map((element) => ({
      kind: element.tags.highway === 'bus_stop' ? 'bus-stop' : 'parking',
      name: element.tags.name ?? null,
      latinName: element.tags['name:en'] ?? null,
      ...middle(element),
    }))
  const rails = elements.filter(({ tags }) => RAILS.has(tags.barrier)).map(({ geometry }) => geometry)
  return { stops, rails }
}

const roadQuery = (ref, bbox) => `way["highway"]["ref"~"(^|;)${ref}(;|$)"](${bbox})`
// Ways that do not open the edge of the road the way a junction does.
const MINOR_WAYS = new Set(['service', 'track', 'path', 'footway', 'steps', 'cycleway', 'bus_stop', 'rest_area', 'passing_place'])
const DRIVABLE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service'])
const SMALL_WAYS = new Set(['tertiary', 'unclassified', 'residential', 'service']) // often without a lane count
const RAILS = new Set(['guard_rail', 'jersey_barrier'])
const STOPS = new Set(['bus_stop', 'rest_area', 'passing_place'])

function middle({ lat, lon, bounds }) {
  if (!bounds) return { lat, lon }
  return { lat: (bounds.minlat + bounds.maxlat) / 2, lon: (bounds.minlon + bounds.maxlon) / 2 }
}

/** Sights and services inside the map, as { lat, lon, tags }. */
export async function loadLandmarks({ bbox }) {
  const elements = await askAround(bbox, (bbox) =>
    `[out:json][timeout:60][bbox:${bbox}];(nwr["tourism"];nwr["historic"]["name"];` +
      `nwr["amenity"~"^(restaurant|cafe|fast_food|fuel|toilets|public_bath|place_of_worship)$"];nwr["shop"="convenience"];` +
      `nwr["natural"~"^(peak|hot_spring)$"];nwr["leisure"="park"]["name"];nwr["aerialway"="station"];);out center;`,
  )
  return elements.map(({ lat, lon, center, tags }) => ({ lat, lon, ...center, tags }))
}

const PATHS = {
  road: ['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'road'],
  track: ['track'],
  path: ['path', 'footway', 'steps', 'cycleway', 'pedestrian', 'bridleway'],
}
const PATH_KINDS = new Map(Object.entries(PATHS).flatMap(([kind, names]) => names.map((name) => [name, kind])))

/**
 * What the game shows without driving on it: { ways, towers, cables, gates, falls }. Ways are { id, kind, tags, nodes, points }, `kind` among
 * road, track and path. `cables` are { nodes, voltage }: the towers they hang from. `gates` (torii) and `falls` have `points`, one or more.
 * Asked apart from the roads: a new wish here does not download them again.
 */
export async function loadSurroundings({ bbox }) {
  const elements = await askAround(bbox, (bbox) =>
    `[out:json][timeout:120][bbox:${bbox}];(way["highway"~"^(${[...PATH_KINDS.keys()].join('|')})(_link)?$"];` +
      `node["power"="tower"];way["power"="line"];nwr["man_made"="torii"];nwr["ceremonial_gate"="torii"];node["waterway"="waterfall"];);out geom;`,
  )
  const pick = (is) => elements.filter(({ type, tags }) => type !== 'relation' && is(tags))
  const pointsOf = ({ lat, lon, geometry }) => geometry ?? [{ lat, lon }]
  return {
    ways: pick((tags) => tags.highway).map(({ id, tags, nodes, geometry }) => ({ id, kind: PATH_KINDS.get(tags.highway.replace('_link', '')), tags, nodes, points: geometry })),
    towers: pick((tags) => tags.power === 'tower').map(({ id, lat, lon }) => ({ id, lat, lon })),
    cables: pick((tags) => tags.power === 'line').map(({ nodes, geometry, tags }) => ({ nodes, points: geometry, voltage: Math.max(0, ...(tags.voltage ?? '').split(';').map(Number).filter(Boolean)) })),
    gates: pick((tags) => tags.man_made === 'torii' || tags.ceremonial_gate === 'torii').map((e) => ({ id: e.id, tags: e.tags, points: pointsOf(e) })),
    falls: pick((tags) => tags.waterway === 'waterfall').map((e) => ({ tags: e.tags, points: pointsOf(e) })),
  }
}

/** `bbox`: [south, west, north, east], or several of them: a long map is not one full rectangle. */
async function askAround(bbox, write) {
  const found = new Map()
  for (const box of typeof bbox[0] === 'number' ? [bbox] : bbox) for (const element of await ask(write(box))) found.set(`${element.type}${element.id}`, element)
  return [...found.values()]
}

async function ask(query) {
  const name = `osm-${createHash('sha1').update(query).digest('hex').slice(0, 12)}.json`
  const raw = await download(name, 'https://overpass-api.de/api/interpreter', {
    method: 'POST',
    body: new URLSearchParams({ data: query }),
    headers: { Accept: 'application/json' },
  })
  return JSON.parse(raw).elements
}

/** Shortest way through the given nodes, in order: side branches and split carriageways do not matter. */
export function findRoute(ways, nodes, tunnels = {}) {
  const places = new Map()
  const links = new Map()
  for (const way of ways) {
    way.nodes.forEach((node, i) => {
      places.set(node, way.geometry[i])
      if (!links.has(node)) links.set(node, [])
      if (i === 0) return
      const previous = way.nodes[i - 1]
      const length = degreesApart(way.geometry[i - 1], way.geometry[i])
      links.get(node).push({ to: previous, way, length, along: false })
      links.get(previous).push({ to: node, way, length, along: true })
    })
  }
  for (const node of nodes) if (!places.has(node)) throw new Error(`Node ${node} is not on this road`)

  const legs = nodes.slice(1).map((end, i) => shortestPath(links, nodes[i], end))
  const steps = legs.flatMap((leg, i) => (i ? leg.slice(1) : leg))
  Object.assign(steps[0], { way: steps[1].way, along: steps[1].along })
  return steps.map(({ node, way: { id, tags }, along }) => {
    const unknown = tags.lanes === undefined && SMALL_WAYS.has(tags.highway)
    const lanes = unknown ? null : Number(tags.lanes ?? 2)
    if (!unknown && (!Number.isInteger(lanes) || lanes < 1 || lanes > MAX_LANES)) {
      throw new Error(`Way ${id} has ${tags.lanes} lanes: expected 1 to ${MAX_LANES}`)
    }
    const is = (tag) => tags[tag] !== undefined && tags[tag] !== 'no'
    const tunnel = is('tunnel') ? { ...tunnelSize(tags), ...tunnels[id] } : null
    const ahead = unknown ? null : lanesAhead(tags, lanes, along)
    const name = tags.ref ? `Route ${tags.ref}` : null
    return { ...places.get(node), node, way: id, name, lanes, lanesAhead: ahead, bridge: is('bridge'), tunnel, melody: tags.traffic_calming === 'メロディーライン' }
  })
}

/** Dijkstra, as steps { node, way, along }: the way leading to each node, and whether it is drawn in our direction. */
function shortestPath(links, start, end) {
  const best = new Map([[start, { length: 0 }]])
  const open = new Set([start])
  while (open.size) {
    const node = [...open].reduce((a, b) => (best.get(b).length < best.get(a).length ? b : a))
    if (node === end) break
    open.delete(node)
    for (const { to, way, length, along } of links.get(node)) {
      const total = best.get(node).length + length
      if (total >= (best.get(to)?.length ?? Infinity)) continue
      best.set(to, { length: total, from: node, way, along })
      open.add(to)
    }
  }
  if (!best.has(end)) throw new Error(`No continuous road from ${start} to ${end}`)

  const steps = []
  for (let node = end; node !== undefined; node = best.get(node).from) {
    steps.unshift({ node, way: best.get(node).way, along: best.get(node).along })
  }
  return steps
}

/** `along`: the way is drawn in the direction of the route. */
function lanesAhead(tags, lanes, along) {
  if (tags.oneway === 'yes' || tags.oneway === '-1') return (tags.oneway === 'yes') === along ? lanes : 0
  const ahead = Number(tags[along ? 'lanes:forward' : 'lanes:backward'])
  const against = Number(tags[along ? 'lanes:backward' : 'lanes:forward'])
  if (ahead >= 0 && ahead <= lanes) return ahead
  if (against >= 0 && against <= lanes) return lanes - against
  return lanes % 2 ? null : lanes / 2
}

/** Road width (null when unknown) and free height, in metres. */
function tunnelSize(tags) {
  const metres = (value) => (/^\d+(\.\d+)?( ?m)?$/.test(value ?? '') ? parseFloat(value) : null)
  return { width: metres(tags.width), clearance: metres(tags.maxheight) ?? LEGAL_CLEARANCE }
}

const degreesApart = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180))
