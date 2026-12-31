// How tall the trees really are, seen from space: the canopy height map of Meta and WRI, a dot per metre.
import { fromUrl } from 'geotiff'
import { BLOCK } from '../../src/game/blocks.ts'

const SOURCE = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm'
export const CANOPY_CREDIT = { label: 'Canopée Meta/WRI', url: 'https://registry.opendata.aws/dataforgood-fb-forestsv2/' }
const ZOOM = 10 // of the files
const TREE = 3 // metres: below, grass and bushes
const NO_DATA = 100 // taller than any tree of Japan

/** 0 to 1 over the world, from the west and from the north. */
export const toWorld = ([lat, lon]) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2]

/** Name of a file: at each zoom, which quarter. */
export const quadkey = (x, y, zoom = ZOOM) =>
  Array.from({ length: zoom }, (_, k) => zoom - 1 - k).map((bit) => ((x >> bit) & 1) + 2 * ((y >> bit) & 1)).join('')

/** Mean height of the trees in a square of dots, or 0 when they cover less than half of it. `read(x, y)`: metres. */
export function heightOf(read, x0, y0, x1, y1) {
  let [sum, trees, all] = [0, 0, 0]
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const height = read(x, y)
      all++
      if (height < TREE || height >= NO_DATA) continue
      sum += height
      trees++
    }
  }
  return all && trees >= all / 2 ? Math.round(sum / trees) : 0
}

/** The server drops connections now and then: asks again, a little later each time. */
async function insist(read, tries = 6) {
  for (let i = 1; ; i++) {
    try {
      return await read()
    } catch (error) {
      if (i === tries) throw error
      await new Promise((resolve) => setTimeout(resolve, 2000 * i))
    }
  }
}

/** Blocks side by side, as { row, from, to }. */
export function runsOfBlocks(blocks, across) {
  const runs = []
  for (const block of blocks) {
    const [row, col] = [Math.floor(block / across), block % across]
    const last = runs.at(-1)
    if (last?.row === row && last.to === col) last.to++
    else runs.push({ row, from: col, to: col + 1 })
  }
  return runs
}

/** Metres of trees on each square of the terrain, a byte each. Only in its blocks: the rest is out of sight of the roads. */
export async function readCanopy({ cols, rows, cell, originX, originZ, blocks }, toDegrees) {
  const packed = Buffer.alloc(cols * rows)
  const files = new Map()
  const open = async (key) => {
    if (!files.has(key)) files.set(key, await insist(async () => (await fromUrl(`${SOURCE}/${key}.tif`)).getImage()))
    return files.get(key)
  }
  // The grid follows the parallels closely enough: a line of the map for each of its rows, a column for each of its columns.
  const size = (await open(quadkey(...toWorld(toDegrees(originX, originZ)).map((v) => Math.floor(v * 2 ** ZOOM))))).getWidth()
  const dots = size * 2 ** ZOOM
  const columns = Array.from({ length: cols + 1 }, (_, col) => Math.floor(toWorld(toDegrees(originX + (col - 0.5) * cell, originZ))[0] * dots))
  const lines = Array.from({ length: rows + 1 }, (_, row) => Math.floor(toWorld(toDegrees(originX, originZ + (row - 0.5) * cell))[1] * dots))
  for (const run of runsOfBlocks(blocks, Math.ceil(cols / BLOCK))) {
    const [from, to] = [run.row * BLOCK, Math.min(rows, (run.row + 1) * BLOCK)]
    const [first, last] = [run.from * BLOCK, Math.min(cols, run.to * BLOCK)]
    const [left, right, top, bottom] = [columns[first], columns[last], lines[from], lines[to]]
    const width = right - left
    const heights = new Uint8Array(width * (bottom - top))
    for (let ty = Math.floor(top / size); ty * size < bottom; ty++) {
      for (let tx = Math.floor(left / size); tx * size < right; tx++) {
        const [x0, y0, x1, y1] = [Math.max(left, tx * size), Math.max(top, ty * size), Math.min(right, (tx + 1) * size), Math.min(bottom, (ty + 1) * size)]
        const key = quadkey(tx, ty)
        const [part] = await insist(async () => {
          try {
            return await (await open(key)).readRasters({ window: [x0 - tx * size, y0 - ty * size, x1 - tx * size, y1 - ty * size] })
          } catch (error) {
            files.delete(key) // it remembers what failed
            throw error
          }
        })
        for (let y = y0; y < y1; y++) heights.set(part.subarray((y - y0) * (x1 - x0), (y - y0 + 1) * (x1 - x0)), (y - top) * width + x0 - left)
      }
    }
    const read = (x, y) => heights[(y - top) * width + x - left]
    for (let row = from; row < to; row++) {
      for (let col = first; col < last; col++) packed[row * cols + col] = heightOf(read, columns[col], lines[row], columns[col + 1], lines[row + 1])
    }
  }
  return packed
}
