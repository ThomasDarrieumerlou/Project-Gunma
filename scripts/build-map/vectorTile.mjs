// Reads the points and the lines of a Mapbox vector tile: https://github.com/mapbox/vector-tile-spec
import { gunzipSync } from 'node:zlib'

/** Numbers of 7 bits per byte, from the smallest part. */
function createReader(bytes) {
  let at = 0
  const varint = () => {
    let [value, scale, byte] = [0, 1, 0]
    do {
      if (at >= bytes.length) throw new Error('Vector tile cut short')
      byte = bytes[at++]
      value += (byte & 127) * scale
      scale *= 128
    } while (byte & 128)
    return value
  }
  const take = (length) => bytes.subarray(at, (at += length))
  return { isDone: () => at >= bytes.length, varint, take }
}

/** The fields of a message, as { number: [values] }. Fixed-size numbers are left as bytes. */
function readFields(bytes) {
  const reader = createReader(bytes)
  const fields = {}
  while (!reader.isDone()) {
    const tag = reader.varint()
    const type = tag & 7
    const value = type === 0 ? reader.varint() : type === 1 ? reader.take(8) : type === 5 ? reader.take(4) : reader.take(reader.varint())
    ;(fields[tag >> 3] ??= []).push(value)
  }
  return fields
}

function readPacked(bytes) {
  const reader = createReader(bytes)
  const values = []
  while (!reader.isDone()) values.push(reader.varint())
  return values
}

const unzigzag = (value) => (value % 2 ? -(value + 1) / 2 : value / 2)

/** Lines of a geometry, one list of [x, y] per line. */
function readPaths(bytes, extent) {
  const values = readPacked(bytes)
  const paths = []
  let [x, y] = [0, 0]
  for (let i = 0; i < values.length;) {
    const command = values[i++]
    const kind = command & 7
    if (kind === 7) continue // closes a shape
    for (let k = 0; k < command >> 3; k++) {
      x += unzigzag(values[i++])
      y += unzigzag(values[i++])
      if (kind === 1) paths.push([])
      paths.at(-1).push([x / extent, y / extent])
    }
  }
  return paths
}

/** What a layer holds of one type (1: points, 2: lines), as { paths, properties }. */
function readLayer(tile, name, type) {
  if (!tile.length) return []
  const layers = readFields(tile[0] === 0x1f && tile[1] === 0x8b ? gunzipSync(tile) : tile)[3] ?? []
  return layers.map(readFields).filter((layer) => String(layer[1][0]) === name).flatMap((layer) => {
    const extent = layer[5]?.[0] ?? 4096
    const keys = (layer[3] ?? []).map(String)
    const values = (layer[4] ?? []).map((bytes) => {
      const [value] = Object.values(readFields(bytes)).flat()
      return typeof value === 'number' ? value : String(value)
    })
    return (layer[2] ?? []).map(readFields).filter((feature) => feature[3]?.[0] === type).map((feature) => {
      const tags = readPacked(feature[2]?.[0] ?? Buffer.alloc(0))
      const properties = {}
      for (let i = 0; i < tags.length; i += 2) properties[keys[tags[i]]] = values[tags[i + 1]]
      return { paths: readPaths(feature[4][0], extent), properties }
    })
  })
}

/** Points of a layer, as { x, y, properties }: x and y go from 0 to 1 across the tile. Those beyond its edges belong to its neighbours. */
export const readPoints = (tile, name) =>
  readLayer(tile, name, 1).flatMap(({ paths: [[[x, y]]], properties }) => (x < 0 || x >= 1 || y < 0 || y >= 1 ? [] : [{ x, y, properties }]))

/** Lines of a layer, as { points: [[x, y]], properties }. They go a little past the edges of the tile, over those of its neighbours. */
export const readLines = (tile, name) => readLayer(tile, name, 2).flatMap(({ paths, properties }) => paths.map((points) => ({ points, properties })))
