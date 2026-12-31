import { COARSE } from '../game/blocks'
import type { MapAssets } from '../game/maps'
import type { TerrainLayout, Water } from '../game/track'
import { PLANTS, type Plant, type VegetationLayout } from '../game/vegetation'

/** What the worker needs. */
export interface ReliefData {
  /** One point out of `COARSE` of the ground: enough for its light and shadow. */
  terrain: Pick<TerrainLayout, 'cols' | 'rows' | 'cell' | 'scaleY'>
  samples: Uint16Array
  /** What grows there, square by square. */
  vegetation: VegetationLayout & { kinds: Uint8Array }
  /** In squares of the whole terrain. */
  water: Water[]
}

/** Colours of the ground by what grows there. */
const GROUND: Record<Plant, [red: number, green: number, blue: number]> = {
  none: [242, 243, 238],
  conifer: [186, 220, 194],
  broadleaf: [205, 230, 190],
  bamboo: [212, 233, 178],
  orchard: [232, 236, 200],
  field: [246, 238, 214],
  paddy: [226, 240, 226],
  wasteland: [230, 235, 216],
}
const WATER = '#90daee'
/** Pixels per point: the lakes keep a neat shore. */
const SHARP = 2

/** Light and shadow of the relief seen from above, one pixel per point of the terrain grid. */
export function shadeRelief({ cols, rows, cell, scaleY }: ReliefData['terrain'], samples: Uint16Array): Uint8ClampedArray<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(4 * cols * rows)
  const slope = scaleY / (2 * cell)
  for (let row = 0, i = 0; row < rows; row++) {
    const up = row > 0 ? cols : 0
    const down = row < rows - 1 ? cols : 0
    for (let col = 0; col < cols; col++, i++) {
      // Lit from the north-west, as on paper maps. Faint: the roads come first.
      const east = (samples[col < cols - 1 ? i + 1 : i]! - samples[col > 0 ? i - 1 : i]!) * slope
      const south = (samples[i + down]! - samples[i - up]!) * slope
      const light = 0.86 + (0.14 * (1 + east + south)) / Math.sqrt(1 + east * east + south * south)
      pixels[4 * i] = pixels[4 * i + 1] = pixels[4 * i + 2] = 255 * light
      pixels[4 * i + 3] = 255
    }
  }
  return pixels
}

/** Forests and fields, one pixel per square. */
function drawPlants({ cols, rows, kinds }: ReliefData['vegetation']): OffscreenCanvas {
  const canvas = new OffscreenCanvas(cols, rows)
  const colors = PLANTS.map((plant) => GROUND[plant])
  const pixels = new Uint8ClampedArray(4 * kinds.length).fill(255)
  kinds.forEach((kind, i) => pixels.set(colors[kind]!, 4 * i))
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, cols, rows), 0, 0)
  return canvas
}

/** Draws the relief, the forests and the fields, and the lakes. */
export function drawRelief({ terrain, samples, vegetation, water }: ReliefData): OffscreenCanvas {
  const { cols, rows, cell } = terrain
  const canvas = new OffscreenCanvas(SHARP * cols, SHARP * rows)
  const context = canvas.getContext('2d')!
  const shade = new OffscreenCanvas(cols, rows)
  shade.getContext('2d')!.putImageData(new ImageData(shadeRelief(terrain, samples), cols, rows), 0, 0)
  context.imageSmoothingQuality = 'high'
  context.drawImage(shade, 0, 0, canvas.width, canvas.height)
  // Larger squares: blending them softens the limits.
  const share = (SHARP * vegetation.cell) / cell
  context.globalCompositeOperation = 'multiply'
  context.drawImage(drawPlants(vegetation), 0, 0, vegetation.cols * share, vegetation.rows * share)
  context.globalCompositeOperation = 'source-over'
  const square = SHARP / COARSE
  context.fillStyle = WATER
  for (const { strips } of water) for (const [row, from, to] of strips) context.fillRect(from * square, row * square, (to - from + 1) * square, 2 * square)
  return canvas
}

/** The picture under the plan. Made in a worker while the player drives: it takes over a second, and opening the map must not wait. */
export class Relief {
  /** Address of the picture. */
  readonly url: Promise<string>
  private readonly worker = new Worker(new URL('./relief.worker.ts', import.meta.url), { type: 'module' })

  constructor({ data: { terrain, water }, ground: { coarse }, vegetation: { layout, kinds } }: MapAssets) {
    this.url = new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }: MessageEvent<Blob>) => {
        this.worker.terminate()
        resolve(URL.createObjectURL(data))
      }
      this.worker.onerror = ({ message }) => reject(new Error(message))
    })
    this.url.catch((cause: unknown) => console.error('Relief of the map:', cause)) // the roads still show without it
    const request: ReliefData = { terrain: { cols: coarse.cols, rows: coarse.rows, cell: COARSE * terrain.cell, scaleY: terrain.scaleY }, samples: coarse.heights, vegetation: { ...layout, kinds }, water }
    this.worker.postMessage(request)
  }

  dispose(): void {
    this.worker.terminate()
    this.url.then((url) => URL.revokeObjectURL(url), () => {})
  }
}
