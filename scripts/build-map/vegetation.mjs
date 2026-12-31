// What grows around the roads. The official map puts symbols, not areas: each square takes the nearest one.
import { PLANTS } from '../../src/game/vegetation.ts'

const CELL = 16 // metres
/** Metres around its symbol that a plant may cover: about how far apart the map puts them. */
const REACH = { field: 65, paddy: 65, orchard: 65, bamboo: 60, wasteland: 130, conifer: 320, broadleaf: 320 }

/** `symbols`: { x, z, plant } in metres. Returns { layout, packed }, over the same area as the terrain. */
export function mapVegetation(symbols, { cols, rows, cell, originX, originZ }) {
  const layout = { cell: CELL, cols: Math.ceil((cols * cell) / CELL), rows: Math.ceil((rows * cell) / CELL) }
  const packed = Buffer.alloc(layout.cols * layout.rows)
  const nearest = new Float32Array(packed.length).fill(Infinity)
  for (const { x, z, plant } of symbols) {
    const reach = REACH[plant]
    const [u, v] = [(x - originX) / CELL - 0.5, (z - originZ) / CELL - 0.5]
    const around = reach / CELL
    for (let row = Math.max(0, Math.ceil(v - around)); row <= Math.min(layout.rows - 1, v + around); row++) {
      for (let col = Math.max(0, Math.ceil(u - around)); col <= Math.min(layout.cols - 1, u + around); col++) {
        const distance = Math.hypot(col - u, row - v)
        const i = row * layout.cols + col
        if (distance > around || distance >= nearest[i]) continue
        nearest[i] = distance
        packed[i] = PLANTS.indexOf(plant)
      }
    }
  }
  return { layout, packed }
}
