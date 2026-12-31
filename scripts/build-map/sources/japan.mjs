// Japan: Geospatial Information Authority (GSI). Another country needs a file exporting the same names.
import { PNG } from 'pngjs'
import { download } from '../download.mjs'
import { unzip } from '../unzip.mjs'
import { readLines, readPoints } from '../vectorTile.mjs'

const TILES = 'https://cyberjapandata.gsi.go.jp/xyz'
const LAYERS = [
  { id: 'dem1a_png', zoom: 17, precise: true }, // 1 m airborne lidar
  { id: 'dem5a_png', zoom: 15 },
  { id: 'dem_png', zoom: 14 },
]
const EDGE_ZOOM = 18
const EDGE_SCALE = '2500' // the 1:25,000 edges are too coarse

export const credits = [
  { label: 'GSI Japon', url: 'https://maps.gsi.go.jp/development/ichiran.html' },
  { label: 'JARTIC', url: 'https://www.jartic.or.jp/service/opendata/' },
  { label: 'MLIT, recensement routier 2021', url: 'https://www.mlit.go.jp/road/census/r3/' }, // `laneWidths` of maps/*.json
]

function tilePosition(lat, lon, zoom) {
  const size = 2 ** zoom
  const x = ((lon + 180) / 360) * size
  const y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * size
  return [x, y]
}

const KEPT = 3000 // tiles in memory, a quarter of a megabyte each
const tiles = new Map()
function loadTile({ id, zoom }, x, y) {
  const name = `${id}-${zoom}-${x}-${y}.png`
  if (!tiles.has(name)) {
    const tile = download(name, `${TILES}/${id}/${zoom}/${x}/${y}.png`)
    tiles.set(name, tile.then((data) => (data.length ? PNG.sync.read(data).data : null)))
    if (tiles.size > KEPT) tiles.delete(tiles.keys().next().value) // the oldest
  }
  return tiles.get(name)
}

/** Height on a dot of a layer, counted from the corner of the world. Undefined where it has none. */
async function readDot(layer, col, row) {
  const pixels = await loadTile(layer, Math.floor(col / 256), Math.floor(row / 256))
  if (!pixels) return undefined
  const i = ((row % 256) * 256 + (col % 256)) * 4
  const value = pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2]
  return value === 2 ** 23 ? undefined : (value < 2 ** 23 ? value : value - 2 ** 24) * 0.01
}

/** Ground height from the finest layer that has data there. `isFar`: from a road, where 5 m between two measures are enough. */
export async function elevation(lat, lon, isFar = false) {
  for (const layer of LAYERS) {
    if (isFar && layer.precise) continue
    const [x, y] = tilePosition(lat, lon, layer.zoom).map((value) => value * 256)
    const height = await readDot(layer, Math.floor(x), Math.floor(y))
    if (height === undefined) continue
    if (isFar || layer.precise) return { height, precise: layer.precise ?? false }
    // Its dots are metres apart: without a slope between them, a road would climb stairs.
    const [col, row] = [Math.floor(x - 0.5), Math.floor(y - 0.5)]
    const [u, v] = [x - 0.5 - col, y - 0.5 - row]
    const [a, b, c, d] = await Promise.all([[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => readDot(layer, col + dx, row + dy)))
    const [top, bottom] = [[a, b], [c, d]].map(([left = height, right = height]) => left + (right - left) * u)
    return { height: top + (bottom - top) * v, precise: false }
  }
  throw new Error(`No elevation at ${lat}, ${lon}`)
}

const SYMBOL_ZOOM = 15 // the finer level has the same symbols
/** Symbols of the plants, by `vt_code`: https://maps.gsi.go.jp/help/pdf/vector/optbv_featurecodes.pdf */
const PLANT_CODES = {
  6311: 'paddy', 6312: 'field', 6313: 'field', // tea
  6314: 'orchard', 6321: 'broadleaf', 6322: 'conifer', 6323: 'bamboo',
  6325: 'wasteland', 6326: 'wasteland', 6327: 'wasteland', // dwarf pines and bamboo grass
}
/** Metres, from the width classes of the official map. The wider ones are measured on their edges. */
const ROAD_WIDTHS = { '3m未満': 2.6, '3m-5.5m未満': 4, '5.5m-13m未満': 6 }
const ROCK_CLIFF = 7511
const WATERFALL = 5521
const VALLEY_NAME = 323 // valleys, banks, waterfalls...

/** Tiles of the official vector map between two corners, as { tile, toDegrees }. `toDegrees` places a spot of the tile, from 0 to 1. */
async function loadTiles(corners) {
  const spots = corners.map(([lat, lon]) => tilePosition(lat, lon, SYMBOL_ZOOM).map(Math.floor))
  const [xs, ys] = [0, 1].map((k) => spots.map((spot) => spot[k]).sort((a, b) => a - b))
  const names = []
  for (let x = xs[0]; x <= xs.at(-1); x++) for (let y = ys[0]; y <= ys.at(-1); y++) names.push([x, y])
  const size = 2 ** SYMBOL_ZOOM
  return Promise.all(names.map(async ([x, y]) => ({
    tile: await download(`bvmap-${SYMBOL_ZOOM}-${x}-${y}.pbf`, `${TILES}/optimal_bvmap-v1/${SYMBOL_ZOOM}/${x}/${y}.pbf`),
    toDegrees: (u, v) => ({ lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + v)) / size))) * 180) / Math.PI, lon: ((x + u) / size) * 360 - 180 }),
  })))
}

/** Symbols of the plants on the official map between two corners, as { lat, lon, plant }. */
export async function loadVegetation(...corners) {
  return (await loadTiles(corners)).flatMap(({ tile, toDegrees }) =>
    readPoints(tile, 'Anno').flatMap(({ x, y, properties }) => {
      const plant = PLANT_CODES[properties.vt_code]
      return plant ? [{ ...toDegrees(x, y), plant }] : []
    }))
}

/**
 * What the official map draws around the roads between two corners: `widths` of the small ones, in metres, `cliffs` of rock and `falls`.
 * Lines of { lat, lon }, and `fallNames`: { lat, lon, name }.
 */
export async function loadLandforms(...corners) {
  const tiles = await loadTiles(corners)
  const read = (layer, pick) => tiles.flatMap(({ tile, toDegrees }) =>
    readLines(tile, layer).flatMap(({ points, properties }) => {
      const found = pick(properties)
      return found ? [{ ...found, points: points.map(([x, y]) => toDegrees(x, y)) }] : []
    }))
  return {
    widths: read('RdCL', ({ vt_rnkwidth: rank }) => ROAD_WIDTHS[rank] && { width: ROAD_WIDTHS[rank] }),
    cliffs: read('TpgphLine', ({ vt_code: code }) => code === ROCK_CLIFF && {}).map(({ points }) => points),
    falls: read('WStrL', ({ vt_code: code }) => code === WATERFALL && {}).map(({ points }) => points),
    fallNames: tiles.flatMap(({ tile, toDegrees }) => readPoints(tile, 'Anno').flatMap(({ x, y, properties: { vt_code: code, vt_text: name } }) =>
      (code === VALLEY_NAME && name.endsWith('滝') ? [{ ...toDegrees(x, y), name }] : []))),
  }
}

/** Official map features around the given positions, as { properties, points: [{ lat, lon }] }. */
async function loadLines(positions) {
  const names = new Set(
    positions.map(([lat, lon]) => tilePosition(lat, lon, EDGE_ZOOM).map(Math.floor).join('/')),
  )
  const lines = []
  for (const name of names) {
    const file = `fgd-${EDGE_ZOOM}-${name.replace('/', '-')}.json`
    const raw = await download(file, `${TILES}/experimental_fgd/${EDGE_ZOOM}/${name}.geojson`)
    for (const { properties, geometry } of raw.length ? JSON.parse(raw).features : []) {
      if (geometry.type !== 'LineString' || properties.orgGILvl !== EDGE_SCALE) continue
      lines.push({ properties, points: geometry.coordinates.map(([lon, lat]) => ({ lat, lon })) })
    }
  }
  return lines
}

/** Official lines along the roads around the given positions, each as { lat, lon } points. */
export async function loadRoadLines(positions) {
  const lines = await loadLines(positions)
  const pick = (name, type) => lines.filter(({ properties: p }) => p.class === name && p.type === type).map(({ points }) => points)
  return {
    edges: pick('RdEdg', '真幅道路'), // a road drawn at its true width, sidewalks included
    kerbs: pick('RdCompt', '歩道'), // between the lanes and a sidewalk
    gutters: pick('RdCompt', '側溝'),
    banks: pick('WL', '水涯線（河川）'),
    streams: pick('WL', '一条河川'), // too narrow to have two banks on the map
  }
}

/** Pieces of official building outlines, cut at the edge of the tiles. `solid`: concrete or steel, usually 3 floors or more. */
export async function loadBuildingLines(positions) {
  const lines = await loadLines(positions)
  return lines
    .filter(({ properties: p }) => p.class === 'BldL' && !p.type.includes('無壁舎')) // no walls: canopies
    .map(({ properties, points }) => ({ points, solid: properties.type.includes('堅ろう') }))
}

const RULES = 'https://www.jartic.or.jp/d/opendata'
const RULE = { limit: '112', noOvertaking: '17', noStopping: '65', noParking: '115', stop: '63', crossing: '85', signals: '98' }

/**
 * Traffic rules of a prefecture, as its police publishes them every month (JARTIC): speed `limits` ({ line, limit }),
 * `noOvertaking` and `noParking` lines, `stops` ({ place, from }: null when the side they are reached from is unknown), `crossings` and
 * `signals`. Positions are { lat, lon }.
 */
export async function loadRules(prefecture) {
  const list = JSON.parse(await download('jartic-index.json', `${RULES}/opendata.json`))
  const { targetList } = list.find(({ type }) => type === 'typeD')
  const file = targetList.find(({ link }) => link.endsWith(`_${prefecture}.zip`))
  if (!file) throw new Error(`JARTIC has no prefecture named ${prefecture}`)
  const archive = await download(`jartic-${prefecture}.zip`, RULES + file.link)
  if (!archive.length) throw new Error(`JARTIC replaced its files: delete jartic-* from data/raw and start again`)

  const [header, ...rows] = new TextDecoder('shift_jis')
    .decode(unzip(archive, '.csv'))
    .split('\r\n')
    .filter(Boolean)
    .map((row) => row.slice(1, -1).split('","'))
  const column = (name) => {
    const index = header.indexOf(name)
    if (index < 0) throw new Error(`JARTIC no longer has the column ${name}`)
    return index
  }
  const [code, places, entries, speed] = ['共通規制種別コード', '規制場所の経度緯度', '進入方向(座標)', '速度'].map(column)
  /** "lon lat;lon lat/lon lat;lon lat": points of one or several lines. */
  const read = (text) =>
    text.split('/').filter(Boolean).map((line) =>
      line.split(';').filter(Boolean).map((point) => {
        const [lon, lat] = point.trim().split(' ').map(Number)
        return { lat, lon }
      }),
    )
  const pick = (kind) => rows.filter((row) => row[code] === kind)
  const spots = (kind) => pick(kind).flatMap((row) => read(row[places]).flat())
  return {
    limits: pick(RULE.limit).flatMap((row) => read(row[places]).map((line) => ({ line, limit: Number(row[speed]) }))),
    noOvertaking: pick(RULE.noOvertaking).flatMap((row) => read(row[places])),
    noParking: [...pick(RULE.noParking), ...pick(RULE.noStopping)].flatMap((row) => read(row[places])),
    stops: pick(RULE.stop).flatMap((row) => {
      const [place] = read(row[places]).flat()
      if (!place) return []
      const from = read(row[entries]).flat().filter((p) => p.lat !== place.lat || p.lon !== place.lon)
      return from.length ? from.map((entry) => ({ place, from: entry })) : [{ place, from: null }]
    }),
    crossings: spots(RULE.crossing),
    signals: spots(RULE.signals),
  }
}
