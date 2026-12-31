// Usage: npm run build:map -- haruna     (no name: every file in maps/)
// Reads maps/<id>.json, writes public/maps/<id>/ and lists the map in public/maps/index.json.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { listBranches, listPaths, openRoads } from './branches.mjs'
import { measureBeds } from './bridges.mjs'
import { createBuiltTest, findBuildings, isInside } from './buildings.mjs'
import { createRoadField, pathDistance } from './field.mjs'
import { createProjection, drawRoute } from './geometry.mjs'
import { listGuides } from './guides.mjs'
import { joinRoads } from './junctions.mjs'
import { packBlock, packCoarse } from '../../src/game/blocks.ts'
import { pavedEdges } from '../../src/game/track.ts'
import { Vegetation } from '../../src/game/vegetation.ts'
import { listLamps } from './lamps.mjs'
import * as osm from './osm.mjs'
import { surfaceFit } from './quality.mjs'
import { listMarks } from './marks.mjs'
import { measureRoad, nearestIndex } from './road.mjs'
import { chooseKinds, listDelineators } from './rails.mjs'
import { createSurroundings, describeRoadsides } from './roadsides.mjs'
import { placeCliffs, placeFalls, placeGates, placePylons } from './sights.mjs'
import { createFinder, createPolePlacer, listRoadsideSigns, listSigns, placeRules } from './signs.mjs'
import { findStreams } from './streams.mjs'
import { clearBuildings } from './ground.mjs'
import { findLandmarks } from './landmarks.mjs'
import { walk } from './parkings.mjs'
import { buildPavement } from './pavement.mjs'
import { findPlaces } from './places.mjs'
import { buildTerrain } from './terrain.mjs'
import { CANOPY_CREDIT, readCanopy } from './canopy.mjs'
import { mapVegetation } from './vegetation.mjs'
import { measureVerges } from './verges.mjs'

const MAPS = new URL('../../maps/', import.meta.url)
const OUT = new URL(process.env.MAP_OUT ?? '../../public/maps/', import.meta.url)
const FALL_NAME = 150 // metres from a waterfall to its name on the official map
const STREAMS = 60 // same for the streams
const SCENERY = 130 // buildings are kept up to this far from a road
const GUIDE_REACH = 40 // points along which a direction sign looks for room
const OUTLINE = 60 // points between two of the small drawing of the menu
const GOOD_FIT = 0.9 // below this share of road lying on the real ground, a road is wrong somewhere
const GOOD_SHARE = 0.75 // below this share of precise data, the map deserves a closer look

const round = (n) => Math.round(n * 1000) / 1000
const toDecimetres = (n) => Math.round(n * 10) / 10
const toCentimetres = (heights) => heights.map((height) => Math.round(height * 100))
const readJson = async (url) => JSON.parse(await readFile(url, 'utf8'))

/** What it works on: a large map takes a while. */
const step = (name) => console.log(`${Math.round(performance.now() / 1000)} s, ${Math.round(process.memoryUsage().rss / 1e6)} MB: ${name}`)

async function buildMap(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Invalid map name: ${id}`)
  const { route: routeQuery, source: sourceName, region, ...labels } = await readJson(new URL(`${id}.json`, MAPS))
  const source = await import(`./sources/${sourceName}.mjs`)

  const { roads: requested, buildings: known, lakes, lots, ways } = await osm.loadMap(routeQuery)
  const { route } = requested[0]
  // The time attack uses a part of the main road. By default, all of it.
  const race = routeQuery.race ?? { start: route[0].node, finish: route.at(-1).node }
  const [start, finish] = [race.start, race.finish].map((id) => route.findIndex(({ node }) => node === id))
  if (start < 0 || finish <= start) throw new Error(`${id}: the race must follow the main road`)
  const { toMetres, toDegrees, projection } = createProjection(routeQuery.origin ?? route[start + Math.floor((finish - start + 1) / 2)])
  let samples = 0
  let precise = 0
  const readHeight = async (x, z) => {
    const ground = await source.elevation(...toDegrees(x, z))
    samples++
    if (ground.precise) precise++
    return ground.height
  }
  const isPrecise = async (x, z) => (await source.elevation(...toDegrees(x, z))).precise
  const readFarHeight = async (x, z) => (await source.elevation(...toDegrees(x, z), true)).height
  const around = (line, reach) =>
    line.flatMap((p) => [-reach, 0, reach].flatMap((dx) => [-reach, 0, reach].map((dz) => toDegrees(p.x + dx, p.z + dz))))
  /** Official lines by kind, in metres. */
  const loadLines = async (line, reach) =>
    Object.fromEntries(
      Object.entries(await source.loadRoadLines(around(line, reach))).map(([kind, lines]) => [kind, lines.map((l) => l.map(toMetres))]),
    )
  /** Same, cut into segments. */
  const loadSegments = async (line) =>
    Object.fromEntries(
      Object.entries(await loadLines(line, 15)).map(([kind, lines]) => [kind, lines.flatMap((l) => l.slice(1).map((p, i) => [l[i], p]))]),
    )

  const everyRoad = requested.flatMap((r) => drawRoute(r.route.map(toMetres)).filter((_, i) => i % 20 === 0))
  const parked = readLots({ lots, ways, fixes: routeQuery.parkings }, toMetres)
  // Gone since the official map was drawn: the photo shows a car park there.
  const cleared = Object.values(parked.fixes).flatMap(({ outline }) => (outline ? [outline] : []))
  // The petrol stations of the map file are drawn by the game: the building in their middle goes too.
  const stations = Object.values(parked.fixes).flatMap(({ outline, isStation }) => (isStation ? [outline] : []))
  const middleOf = (outline) => ['x', 'z'].map((axis) => outline.reduce((sum, p) => sum + p[axis], 0) / outline.length)
  const buildings = known
    ? findBuildings(
        (await source.loadBuildingLines(around(everyRoad, SCENERY))).map((l) => ({ ...l, points: l.points.map(toMetres) })),
        known.map((b) => ({ ...b, outline: b.outline.map(toMetres) })),
      ).filter(({ outline }) => !cleared.some((lot) => outline.filter((p) => isInside(lot, p.x, p.z)).length > outline.length / 2) && !stations.some((lot) => isInside(lot, ...middleOf(outline))))
    : []
  step(`${buildings.length} buildings`)
  const isBuilt = createBuiltTest(buildings)
  const clearHeight = await clearBuildings(buildings, readHeight)
  // A stretch of road read by hand on the relief is no building, even right beside one.
  const traces = requested.flatMap((r) => r.traces ?? []).map((trace) => trace.map(([lat, lon]) => toMetres({ lat, lon })))
  const heightAt = (x, z) => (traces.some((trace) => pathDistance(trace, 2, x, z) < 0) ? readHeight(x, z) : clearHeight(x, z))

  step('roads')
  const surroundings = await readSurroundings(routeQuery, toMetres)
  const roads = []
  for (const [i, { label, route, roadside, traces, laneWidths = routeQuery.laneWidths }] of requested.entries()) {
    const main = i === 0 ? { laneFixes: routeQuery.lanes, origin: route[start] } : {}
    // An end drawn on a road already measured has to be on it: they were not moved the same way.
    const meets = [route[0], route.at(-1)].map(({ node }) =>
      roads.find((_, k) => requested[k].route.some((step) => step.node === node))?.line ?? null)
    roads.push(await measureRoad({ label, route, roadside, traces, meets, laneSections: laneWidths, ...main }, { toMetres, heightAt, isPrecise, loadSegments, isBuilt }))
  }
  step('junctions')
  joinRoads(roads)
  const rules = await loadRules(source, region, toMetres, roads)
  const placed = placeRules(roads, rules)
  const pavement = await buildPavement(roads, parked, { heightAt, isPrecise, isBuilt })
  await measureVerges(roads, heightAt, (x, z) => pavement.isPaved(x, z, 0.3))
  const road = roads[0]
  const stage = { from: nearestIndex(road.line, toMetres(route[start])), to: nearestIndex(road.line, toMetres(route[finish])) }
  const onRoad = createRoadTest(roads)
  const bedAt = await measureBeds(roads, heightAt)
  // Streams stop at the road, except under a bridge.
  const streams = await findStreams(
    await loadLines(everyRoad, STREAMS),
    async (x, z) => bedAt(x, z) ?? heightAt(x, z),
    (p) => (onRoad(p) || pavement.isPaved(p.x, p.z, 1)) && bedAt(p.x, p.z) === undefined,
  )
  const places = [
    { name: 'Départ du chrono', localName: null, road: 0, index: stage.from },
    { name: 'Arrivée du chrono', localName: null, road: 0, index: stage.to },
    ...findPlaces(roads, requested, toMetres, routeQuery.places),
  ]
  step('terrain')
  const terrain = await buildTerrain(roads, { lakes: lakes.map((lake) => lake.map((line) => line.map(toMetres))), streams, paved: pavement.limits }, heightAt, readFarHeight)

  const { originX, originZ, cell, cols, rows } = terrain.layout
  const corners = [toDegrees(originX, originZ), toDegrees(originX + cols * cell, originZ + rows * cell)]
  step('surroundings')
  const symbols = await source.loadVegetation(...corners)
  const vegetation = mapVegetation(symbols.map(({ plant, ...place }) => ({ plant, ...pick(toMetres(place)) })), terrain.layout)
  const grown = new Vegetation({ ...vegetation.layout, originX, originZ }, vegetation.packed)

  const land = createSurroundings(buildings.map(({ outline }) => outline), terrain.water, terrain.layout, grown)
  const fixesOf = (i) => routeQuery.roadsides?.filter(({ road = 0 }) => road === i)
  const roadsides = roads.map((r, i) => describeRoadsides(r, land, fixesOf(i)))
  roads.forEach((r, i) => (r.rails = chooseKinds(r, roadsides[i], land, fixesOf(i))))

  const sides = await listSides(roads, surroundings, readLandforms(await source.loadLandforms(...corners), toMetres), {
    driven: new Set(requested.flatMap((r) => r.route.map(({ way }) => way))),
    routeNodes: new Set(requested.flatMap((r) => r.route.map(({ node }) => node))),
    isPaved: pavement.isPaved, isBuilt, heightOn: terrain.heightOn, readFarHeight,
    isInside: (x, z) => x > originX && x < originX + (cols - 1) * cell && z > originZ && z < originZ + (rows - 1) * cell,
  })
  // `landmarks` of the map file: what OpenStreetMap does not know.
  const falls = sides.sights.falls.map(({ name, points: [[x, , z]] }) => ({ at: { x, z }, tags: { waterway: 'waterfall', ...(name && { name }) } }))
  const landmarks = findLandmarks(roads, [...(await osm.loadLandmarks(routeQuery)), ...(routeQuery.landmarks ?? []), ...falls], (p) => p.at ?? toMetres(p), routeQuery.places)

  // The mouth of a small road stays free, like the corners of the junctions.
  const isOnBranch = (x, z, margin = 0) => sides.branches.some(({ width, points: [a, b] }) => Math.hypot(a[0] - x, a[1] - z) < 12 && pathDistance([a, b].map(([x, z]) => ({ x, z })), width / 2 + margin, x, z) < 0)
  const placePole = createPolePlacer(roads, isBuilt, (x, z, margin) => pavement.isPaved(x, z, margin) || isOnBranch(x, z, margin))
  // Lamps come last: a sign has to stay where it is read.
  const busStops = requested.flatMap(({ roadside }) => roadside.stops.filter(({ kind }) => kind === 'bus-stop').map(toMetres))
  const roadside = listRoadsideSigns(roads, placed, pavement.parkings.filter(({ isStation }) => !isStation), busStops)
  const signs = roads.map((r, i) =>
    [...listSigns(r, placed[i]), ...roadside[i]].flatMap((sign) => {
      if (sign.place) return [{ ...sign, place: { at: sign.place.at.map(round), angle: round(sign.place.angle) } }]
      const at = placePole(i, sign.at, sign.side)
      return at === null ? [] : [{ ...sign, at }]
    }),
  )
  const find = createFinder(roads)
  const destinations = (routeQuery.destinations ?? []).map(({ ends, ...place }) => ({
    ...place,
    ends: ends.map(({ at: [lat, lon], beyond }) => {
      const hit = find(toMetres({ lat, lon }), 60)
      if (!hit) throw new Error(`${id}: ${place.latin} is not on a road`)
      return { road: hit.road, index: hit.index, beyond }
    }),
  }))
  const guides = listGuides(roads, destinations).flatMap(({ road, at, ...guide }) => {
    const free = placePole(road, Math.round(at), -guide.facing, GUIDE_REACH)
    return free === null ? [] : [{ road, at: free, side: -guide.facing, ...guide }]
  })
  const lamps = roads.map(() => [])
  for (const { road, at, reason } of listLamps(roads, placed, rules.signals, buildings)) {
    for (const side of [-1, 1]) {
      const free = placePole(road, at, side)
      if (free === null) continue
      lamps[road].push({ at: free, side, reason })
      break
    }
  }

  const delineators = roads.map((r, i) =>
    listDelineators(r, roadsides[i]).flatMap(({ at, side }) => {
      const free = placePole(i, at, side, 2)
      return free === null ? [] : [{ at: free, side }]
    }),
  )

  const marks = listMarks(roads, placed, rules.signals)

  // Buildings close enough to be seen, and not on the road itself.
  const seen = buildings.filter(
    ({ outline }) =>
      everyRoad.some((p) => Math.hypot(p.x - outline[0].x, p.z - outline[0].z) < SCENERY + 20) && !wallPoints(outline).some(onRoad),
  )

  const folder = new URL(`${id}/`, OUT)
  await mkdir(folder, { recursive: true })
  step('trees')
  const canopy = await readCanopy(terrain.layout, toDegrees) // before writing: a failed download must not leave half a map
  await writeBlocks(folder, terrain, canopy)
  await writeFile(new URL('vegetation.bin', folder), vegetation.packed)
  await writeFile(
    new URL('track.json', folder),
    JSON.stringify({
      projection,
      stage,
      places,
      guides,
      paths: sides.paths.map(({ kind, points }) => ({ kind, points: points.map((p) => p.map(toDecimetres)) })),
      branches: sides.branches.map(({ width, points, ...branch }) => ({ ...branch, width, points: points.map((p) => p.map(round)) })),
      sights: {
        pylons: sides.sights.pylons.map(({ at, angle, height }) => ({ at: at.map(round), angle: round(angle), height })),
        spans: sides.sights.spans,
        gates: sides.sights.gates.map((gate) => ({ ...gate, at: gate.at.map(round), angle: round(gate.angle), width: round(gate.width) })),
        falls: sides.sights.falls.map(({ points, width }) => ({ points: points.map((p) => p.map(round)), width: round(width) })),
        cliffs: sides.sights.cliffs.map((p) => p.map(toDecimetres)),
      },
      landmarks: landmarks.map((l) => ({ ...l, at: l.at.map(round) })),
      roads: roads.map((r, i) => ({
        names: r.names.map(({ from, value }) => ({ from, name: value })),
        points: r.line.map((p) => [round(p.x), round(p.y), round(p.z)]),
        halfWidths: r.halfWidths.map(round),
        banks: r.banks.map(round),
        lanes: r.lanes,
        lanesAhead: r.lanesAhead,
        laneWidths: r.laneWidths,
        carriageways: r.carriageways.map(round),
        bays: r.bays.map((bay) => ({ ...bay, widths: bay.widths.map(round) })),
        sidewalks: r.sidewalks.map((sidewalk) => ({ ...sidewalk, widths: sidewalk.widths.map(round) })),
        gutters: r.gutters,
        roadsides: roadsides[i],
        verges: { left: r.verges.left.map(toCentimetres), right: r.verges.right.map(toCentimetres) },
        rails: r.rails,
        walls: r.walls,
        tunnels: r.tunnels,
        bridges: r.bridges.map(({ from, to, thickness, bed }) => ({ from, to, thickness: round(thickness), bed: bed.map((b) => b.map(round)) })),
        mouths: r.mouths,
        openLines: r.openLines,
        under: r.under,
        links: r.links,
        signs: signs[i],
        lamps: lamps[i],
        delineators: delineators[i],
        crossings: placed[i].crossings,
        stopLines: placed[i].stops,
        marks: marks[i],
        noOvertaking: placed[i].noOvertaking,
      })),
      pavement: {
        tiles: pavement.tiles.map(({ points, triangles }) => ({ points: points.map((p) => p.map(round)), triangles })),
        rims: pavement.rims.map((rim) => rim.map(({ x, y, z, out, width, walkway }) => [x, y, z, out.x, out.z, width, walkway].map(round))),
        arcs: pavement.arcs.map((arc) => arc.map((p) => p.map(round))),
        rails: pavement.rails.map((rail) => rail.map(({ x, y, z }) => [x, y, z].map(round))),
      },
      parkings: pavement.parkings.map(({ name, outline, origin, access, ways: into, stalls, isStation }) => ({
        name,
        ...(isStation && { isStation }),
        outline: outline.map(({ x, z }) => [round(x), round(z)]),
        origin,
        access,
        ways: into.map((way) => way.map(({ x, z }) => [round(x), round(z)])),
        stalls: stalls.map(({ x, y, z, angle, width, isInner, isDisabled }) => ({
          at: [x, y, z].map(round), angle: round(angle), width, isInner, isDisabled: Boolean(isDisabled),
        })),
      })),
      terrain: terrain.layout,
      vegetation: vegetation.layout,
      water: terrain.water,
      streams: streams.map((strip) => strip.map((edge) => edge.map(round))),
      buildings: seen.map(({ outline, solid, height }) => ({
        outline: outline.map((p) => [round(p.x), round(p.z)]),
        ground: round(Math.min(...outline.map((p) => terrain.heightOn(p.x, p.z)))),
        height,
        solid,
      })),
    }),
  )

  const heights = road.line.slice(stage.from, stage.to + 1).map((p) => p.y)
  const fits = await Promise.all(roads.map((r) => surfaceFit(r, heightAt)))
  const measured = roads.map((r, i) => ({
    label: requested[i].label,
    fit: fits[i] === null ? null : round(fits[i]),
    officialEdges: round(r.quality.officialEdges),
    moved: r.quality.moved,
    hidden: r.isHidden.filter(Boolean).length,
    guessed: r.isGuessed.filter(Boolean).length,
    coarse: r.isCoarse.filter(Boolean).length,
  }))
  const quality = {
    preciseRelief: round(precise / samples),
    officialEdges: round(road.quality.officialEdges),
    offCentre: road.quality.offCentre === null ? null : round(road.quality.offCentre),
    roads: measured,
  }
  const info = {
    id,
    ...labels,
    length: stage.to - stage.from,
    totalLength: roads.reduce((sum, r) => sum + r.line.length - 1, 0),
    startHeight: Math.round(heights[0]),
    endHeight: Math.round(heights.at(-1)),
    outline: roads.map(({ line }) => line.filter((_, i) => i % OUTLINE === 0 || i === line.length - 1).map(({ x, z }) => [Math.round(x), Math.round(z)])),
    credits: [osm.credit, ...source.credits, CANOPY_CREDIT],
    quality,
  }
  await register(info)

  const widths = road.halfWidths.map((w) => w * 2)
  console.log({
    ...info,
    outline: undefined,
    credits: undefined,
    quality: { ...quality, roads: measured.map((r) => Object.values(r).join(' | ')) },
    width: [Math.min(...widths), Math.max(...widths)].map(round),
    lanes: roads.map((r) => describeLanes(r)).join(' | '),
    bays: road.bays.map(({ from, side, kind, widths }) => {
      return `${kind} at ${from} m, ${side < 0 ? 'left' : 'right'}, ${widths.length} m long, ${round(Math.max(...widths))} m wide`
    }),
    roads: roads.map((r, i) => `${requested[i].label}: ${r.line.length - 1} m, ${r.links.length} links`),
    buildings: seen.length ? `${seen.length}, floors known for ${seen.filter((b) => b.isKnown).length}` : 0,
    water: terrain.water.map(({ level, strips }) => ({ level: round(level), hectares: Math.round((strips.reduce((s, [, a, b]) => s + b - a, 0) * 16) / 10_000) })),
    railMetres: road.rails.reduce(
      (sums, { from, to, reason }) => ({ ...sums, [reason]: (sums[reason] ?? 0) + to - from + 1 }),
      {},
    ),
    sidewalks: `${roads.flatMap((r) => r.sidewalks).reduce((sum, { widths }) => sum + widths.length, 0)} m`,
    gutters: `${roads.flatMap((r) => r.gutters).reduce((sum, { from, to }) => sum + to - from, 0)} m`,
    roadsides: Object.fromEntries(['soil', 'drain', 'wall'].map((key) => [key, roadsides.flat().reduce((sums, r) => ({ ...sums, [r[key]]: (sums[r[key]] ?? 0) + r.to - r.from + 1 }), {})])),
    vegetation: countBy(symbols, 'plant'),
    landmarks: countBy(landmarks, 'kind'),
    places: places.map(({ name, localName }) => (localName ? `${name} (${localName})` : name)).join(', '),
    signs: countBy(signs.flat(), 'kind'),
    guides: guides.length,
    paths: countBy(sides.paths, 'kind'),
    branches: countBy(sides.branches, 'surface'),
    sights: Object.fromEntries(Object.entries(sides.sights).map(([kind, list]) => [kind, list.length])),
    lamps: countBy(lamps.flat(), 'reason'),
    rails: roads.flatMap((r) => r.rails).reduce((sums, { from, to, kind }) => ({ ...sums, [kind]: (sums[kind] ?? 0) + to - from + 1 }), {}),
    delineators: delineators.flat().length,
    corners: pavement.corners.length,
    parkings: pavement.parkings.map(({ id, name, origin, access, ways: into, stalls }) => `${id} ${name ?? ''}: ${origin}, access ${access} x${into.length}, ${stalls.length} stalls`),
    crossings: placed.flatMap(({ crossings }) => crossings).length,
    speedLimits: `${placed.flatMap(({ limits }) => limits).filter(Boolean).length} m`,
    streams: `${streams.length} strips`,
    bridges: roads.flatMap((r, i) => r.bridges.map(({ from, to, reason, thickness, bed }) => {
      const depth = Math.max(...bed.map((heights, k) => r.line[from + k].y - heights[2]))
      return `${i}: ${from}-${to}, ${depth.toFixed(1)} m deep, deck ${thickness.toFixed(1)} m, ${reason}`
    })),
    tunnels: road.tunnels.map(({ from, to, clearance }) => ({
      length: to - from,
      width: round(widths[Math.round((from + to) / 2)]),
      clearance,
    })),
  })
  if (quality.preciseRelief < GOOD_SHARE) console.warn(`! ${id}: relief is mostly coarse here`)
  for (const { label, fit } of measured) if (fit !== null && fit < GOOD_FIT) console.warn(`! ${id}, ${label}: only ${Math.round(fit * 100)} % lies on the real ground`)
  if (quality.officialEdges < GOOD_SHARE) console.warn(`! ${id}: few official road edges, widths come from the relief`)
}

/** The ground and its trees: in blocks that the game loads around the car, and coarsely for all the map. */
async function writeBlocks(folder, { layout, heights }, canopy) {
  const blocks = new URL('blocks/', folder)
  await rm(blocks, { recursive: true, force: true }) // those of another cut
  await mkdir(blocks)
  for (const block of layout.blocks) await writeFile(new URL(`${block}.bin`, blocks), packBlock(layout, heights, canopy, block))
  await writeFile(new URL('coarse.bin', folder), packCoarse(layout, heights, canopy))
}

/** Such as "2 x 2.75 m (8700 m)" for each section of a road. */
function describeLanes({ lanes, laneWidths }) {
  const kinds = lanes.map((count, i) => `${count} x ${laneWidths[i]} m`)
  return Object.entries(countBy(kinds.map((kind) => ({ kind })), 'kind')).map(([kind, length]) => `${kind} (${length} m)`).join(', ')
}

/** Car parks and the ways to them, in metres. `fixes`: corrections of the map file, by OpenStreetMap id, as [lat, lon] points. */
function readLots({ lots, ways, fixes = {} }, toMetres) {
  const read = (points) => points.map(([lat, lon]) => toMetres({ lat, lon }))
  // Some are only seen on the photo: OpenStreetMap does not know them.
  const unknown = Object.entries(fixes).filter(([id]) => !lots.some((lot) => String(lot.id) === id))
  return {
    lots: [
      ...lots.map((lot) => ({ ...lot, outline: lot.outline?.map(toMetres) ?? null })),
      ...unknown.map(([id, { name = null }]) => ({ id, name, capacity: null, outline: null })),
    ],
    ways: ways.map((points) => ({ points: points.map((p) => ({ id: p.id, ...pick(toMetres(p)) })) })),
    fixes: Object.fromEntries(Object.entries(fixes).map(([id, { outline, access, isOpen, isStation }]) => [id, { isOpen, isStation, outline: outline && read(outline), access: access?.map(read) }])),
  }
}

const pick = ({ x, z }) => ({ x, z })

const countBy = (items, key) => items.reduce((sums, item) => ({ ...sums, [item[key]]: (sums[item[key]] ?? 0) + 1 }), {})

const readLine = (points, toMetres) => points.map((p) => pick(toMetres(p)))

/** What OpenStreetMap knows around the roads, in metres. */
async function readSurroundings(query, toMetres) {
  const { ways, towers, cables, gates, falls } = await osm.loadSurroundings(query)
  const read = (list) => list.map((item) => ({ ...item, points: readLine(item.points, toMetres) }))
  return { ways: read(ways), towers: towers.map(({ id, ...p }) => ({ id, ...pick(toMetres(p)) })), cables: read(cables), gates: read(gates), falls: read(falls) }
}

/** The same for the official map. */
function readLandforms({ widths, cliffs, falls, fallNames }, toMetres) {
  const names = fallNames.map(({ name, ...p }) => ({ name, ...pick(toMetres(p)) }))
  return {
    widths: widths.map(({ width, points }) => ({ width, points: readLine(points, toMetres) })),
    cliffs: cliffs.map((line) => readLine(line, toMetres)),
    falls: falls.map((line) => {
      const points = readLine(line, toMetres)
      return { points, name: names.find(({ x, z }) => Math.hypot(x - points[0].x, z - points[0].z) < FALL_NAME)?.name }
    }),
  }
}

/** The small roads around those of the game, whose edges they open, and what stands there. */
async function listSides(roads, { ways, towers, cables, gates, falls }, land, { driven, routeNodes, isPaved, isBuilt, heightOn, readFarHeight, isInside }) {
  const near = createRoadField(roads, roads.map(pavedEdges))
  const spots = roads.flatMap(({ line }) => line.filter((_, i) => i % 20 === 0 || i === line.length - 1))
  const gapTo = (x, z) => near(x, z, 20)[0]?.distance ?? spots.reduce((least, p) => Math.min(least, Math.hypot(p.x - x, p.z - z)), Infinity)
  const widthAt = createFinder(land.widths.map(({ points }) => ({ line: walk(points) })))
  const branches = openRoads(roads, listBranches(ways, {
    roads, routeNodes, driven, near, isPaved, isBuilt, heightOn,
    widthAt: (x, z) => { const hit = widthAt({ x, z }, 6); return hit && land.widths[hit.road].width },
  }))
  const drops = await placeFalls([...land.falls, ...falls.map(({ tags, points }) => ({ name: tags.name, points }))].filter(({ points: [p] }) => isInside(p.x, p.z)), readFarHeight)
  return {
    paths: listPaths(ways, driven, gapTo, isInside),
    branches,
    sights: {
      ...placePylons(towers, cables, isInside),
      gates: placeGates(gates, ways, roads, near, gapTo),
      falls: drops,
      cliffs: placeCliffs(land.cliffs, gapTo),
    },
  }
}

/** Traffic rules around the roads, in metres. */
async function loadRules(source, region, toMetres, roads) {
  const all = await source.loadRules(region)
  const points = roads.flatMap(({ line }) => line)
  const [xs, zs] = [points.map(({ x }) => x), points.map(({ z }) => z)]
  const [left, right, top, bottom] = [xs.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b)), zs.reduce((a, b) => Math.min(a, b)), zs.reduce((a, b) => Math.max(a, b))]
  const isNear = ({ x, z }) => x > left - 50 && x < right + 50 && z > top - 50 && z < bottom + 50
  const lines = (list) => list.map((line) => line.map(toMetres)).filter((line) => line.some(isNear))
  return {
    limits: all.limits.map(({ line, limit }) => ({ line: line.map(toMetres), limit })).filter(({ line }) => line.some(isNear)),
    noOvertaking: lines(all.noOvertaking),
    noParking: lines(all.noParking),
    stops: all.stops.map(({ place, from }) => ({ place: toMetres(place), from: from && toMetres(from) })).filter(({ place }) => isNear(place)),
    crossings: all.crossings.map(toMetres).filter(isNear),
    signals: all.signals.map(toMetres).filter(isNear),
  }
}

/** Points every half metre at most along the walls of a building. */
const wallPoints = (outline) =>
  outline.flatMap((a, i) => {
    const b = outline[(i + 1) % outline.length]
    const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 2))
    return Array.from({ length: count }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / count, z: a.z + ((b.z - a.z) * k) / count }))
  })

/** Tells whether a spot is on the pavement of a road. */
function createRoadTest(roads) {
  const cells = new Set()
  for (const road of roads) {
    const { left, right } = pavedEdges(road)
    road.line.forEach((p, i) => {
      for (let d = -left[i]; d <= right[i]; d += 0.5) {
        cells.add(`${Math.round(p.x + road.rights[i].x * d)},${Math.round(p.z + road.rights[i].z * d)}`)
      }
    })
  }
  return (p) => cells.has(`${Math.round(p.x)},${Math.round(p.z)}`)
}

async function register(info) {
  const file = new URL('index.json', OUT)
  const maps = await readJson(file).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const others = maps.filter((map) => map.id !== info.id)
  const sorted = [...others, info].sort((a, b) => a.id.localeCompare(b.id))
  await writeFile(file, `${JSON.stringify(sorted, null, 2)}\n`)
}

const names = process.argv.slice(2)
const all = (await readdir(MAPS)).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -5))
for (const id of names.length ? names : all) await buildMap(id)
