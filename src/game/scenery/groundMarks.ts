import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Int8BufferAttribute, Mesh } from 'three'
import { groundMark, type GroundMark } from '../groundMarks'
import { roadStateBytes } from '../roadStates'
import { coversOf } from '../strips'
import { POINT_SPACING, type Mark, type MarkKind, type Track } from '../track'
import { squareOf, type Plan } from './plots'
import { createRoadPaint, ROAD_ATTRIBUTE, STATE_ATTRIBUTE } from './surfaces'
import { paintSettings } from './surfaceSettings'
import { createWear } from './wear'

const PIXELS = 64 // per metre
const SIZE = 1024
const GAP = 8 // pixels between two drawings, so that they do not mix from afar
const STEP = 0.5 // metres between two rows of points: the paint follows the road
const ABOVE = 0.02 // metres over the asphalt
const LANE_MARGIN = 0.25 // metres left on each side of what fills a lane
const COLORS = { white: new Color(paintSettings.white), yellow: new Color(paintSettings.yellow), red: new Color(paintSettings.red), iron: new Color(paintSettings.iron) }

interface Cell extends GroundMark {
  /** Top left corner on the sheet, in pixels. */
  x: number
  y: number
}

/** Everything painted on the lanes of the roads, apart from the lines. */
export function planGroundMarks(tracks: Track[]): Plan {
  const painted = tracks.map((track) => [...track.marks, ...coversOf(track)])
  const cells = layOut(new Set(painted.flat().map(({ kind }) => kind)))
  if (!cells.size) return { plots: [] }
  const material = createRoadPaint(null, { alphaMap: print(cells) })
  const plots = tracks.flatMap((track, i) => {
    const spotOf = ({ at }: Mark) => track.points[Math.min(track.points.length - 1, Math.max(0, Math.round(at)))]!
    let wear: Wear | undefined
    return [...Map.groupBy(painted[i]!, (mark) => squareOf(spotOf(mark)[0], spotOf(mark)[2]).join()).values()].map((marks) => {
      const [x, , z] = spotOf(marks[0]!)
      return { x, z, build: () => [new Mesh(createGeometry(track, marks, cells, (wear ??= createWear(track))), material)] }
    })
  })
  return { plots, materials: [material] }
}

type Wear = ReturnType<typeof createWear>

/** Metres to the right of the middle of the road, for the middle of a mark. */
export function lateralOf({ carriageways, lanes, lanesAhead }: Pick<Track, 'carriageways' | 'lanes' | 'lanesAhead'>, { at, facing, lane, shift = 0 }: Mark): number {
  if (lane === null) return shift
  const [width, count, ahead] = [carriageways[at]!, lanes[at]!, lanesAhead[at]!]
  // On a street of one lane for both ways, on the side of those it is for.
  if (count === 1) return (-facing * width) / 4
  const fromLeft = facing > 0 ? lane : Math.max(ahead, count - 1 - lane)
  return ((2 * fromLeft + 1) / count - 1) * (width / 2)
}

function createGeometry(track: Track, marks: Mark[], cells: Map<MarkKind, Cell>, wear: Wear): BufferGeometry {
  const [positions, uvs, colors, indices, details, states]: number[][] = [[], [], [], [], [], []]
  const last = track.points.length - 1
  for (const mark of marks) {
    const { width, length, color, fills, x, y } = cells.get(mark.kind)!
    const isIron = color === 'iron' // it does not chip
    const wide = fills ? track.carriageways[mark.at]! / track.lanes[mark.at]! - 2 * LANE_MARGIN : width
    const middle = lateralOf(track, mark)
    const rows = Math.ceil(length / STEP)
    for (let row = 0; row <= rows; row++) {
      const away = (row / rows) * length // from the far end, towards the driver
      const spot = Math.min(last, Math.max(0, mark.at - (mark.facing * away) / POINT_SPACING))
      const index = Math.min(last - 1, Math.floor(spot))
      for (const side of [-1, 1]) {
        const lateral = middle + (mark.facing * side * wide) / 2
        const [a, b] = [track.pointAt(index, lateral, ABOVE), track.pointAt(index + 1, lateral, ABOVE)]
        positions!.push(...a.map((value, axis) => value + (b[axis]! - value) * (spot - index)))
        uvs!.push((x + ((side + 1) / 2) * width * PIXELS) / SIZE, 1 - (y + away * PIXELS) / SIZE)
        details!.push(isIron ? -1 : wear(index, lateral), lateral, index * POINT_SPACING)
        states!.push(...roadStateBytes(track, index))
        colors!.push(...COLORS[color].toArray())
      }
      const corner = positions!.length / 3 - 2
      if (row) indices!.push(corner - 2, corner, corner - 1, corner - 1, corner, corner + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions!, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs!, 2))
  geometry.setAttribute('color', new Float32BufferAttribute(colors!, 3))
  geometry.setAttribute(ROAD_ATTRIBUTE, new Float32BufferAttribute(details!, 3))
  geometry.setAttribute(STATE_ATTRIBUTE, new Int8BufferAttribute(states!, 4, true))
  geometry.setIndex(indices!)
  geometry.computeVertexNormals()
  return geometry
}

/** Gives each drawing its place on one sheet, the longest first. */
export function layOut(kinds: Set<MarkKind>): Map<MarkKind, Cell> {
  const cells = new Map<MarkKind, Cell>()
  let [x, y, height] = [GAP, GAP, 0]
  for (const [kind, mark] of [...kinds].map((kind) => [kind, groundMark(kind)] as const).sort(([, a], [, b]) => b.length - a.length)) {
    if (x + mark.width * PIXELS + GAP > SIZE) [x, y, height] = [GAP, y + height + GAP, 0]
    if (y + mark.length * PIXELS + GAP > SIZE) throw new Error('The sheet of the ground marks is full: raise SIZE')
    cells.set(kind, { ...mark, x, y })
    x += Math.ceil(mark.width * PIXELS) + GAP
    height = Math.max(height, Math.ceil(mark.length * PIXELS))
  }
  return cells
}

/** White is paint, black is road. */
function print(cells: Map<MarkKind, Cell>): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')!
  ctx.fillRect(0, 0, SIZE, SIZE)
  ctx.fillStyle = ctx.strokeStyle = '#fff'
  for (const { x, y, width, length, draw } of cells.values()) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, width * PIXELS, length * PIXELS)
    ctx.clip()
    ctx.translate(x, y)
    ctx.scale(PIXELS / 100, PIXELS / 100)
    draw(ctx)
    ctx.restore()
  }
  const texture = new CanvasTexture(canvas)
  texture.anisotropy = 16
  return texture
}
