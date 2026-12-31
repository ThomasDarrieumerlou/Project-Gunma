import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { shineAtNight } from '../lighting/Lighting'
import type { PolePart } from '../poles/Poles'
import type { Guide, Track } from '../track'

/** Blue direction signs, hung over the lane by an arm as on Japanese prefectural roads. Metres. */
export const guideSettings = {
  /** Free height under the board. The law asks for 4.5 for the cars, the standard for 4.7 at least. */
  clearance: 4.8,
  /** From the mast to the near side of the board. */
  arm: 0.7,
  /** Of a board before a junction. After it, one line per place. */
  junction: { width: 2.8, height: 2.1 },
  distances: { width: 2.7, line: 0.52, margin: 0.2 },
  /** Height of the Japanese letters: 20 cm for roads driven at 40 to 60 km/h. */
  letters: 0.2,
  blue: '#0b4a9e',
  white: '#f2f4f2',
  glow: 0.35, // a reflective sign shows up before the headlights are close
  /** Sharpness of the letters, in pixels per metre. All boards share one picture. */
  pixels: 110,
}

const ATLAS = 2048 // pixels
const THICK = 0.06

const sizeOf = ({ places }: Guide): [width: number, height: number] => {
  const { junction, distances } = guideSettings
  return places ? [distances.width, places.length * distances.line + 2 * distances.margin] : [junction.width, junction.height]
}

/** Each mast stands on the ground, its board (z) towards the cars it is for. They keep left: their lane is on its right. */
export const placeGuides = (tracks: Track[], guides: Guide[]): Matrix4[] =>
  guides.map(({ road, at, side, facing }) => {
    const track = tracks[road]!
    const [dirX, dirZ] = track.directionAt(at)
    const up = new Vector3(0, 1, 0)
    const towards = new Vector3(-dirX * facing, 0, -dirZ * facing)
    return new Matrix4().makeBasis(up.clone().cross(towards), up, towards).setPosition(...track.standAt(at, side))
  })

type Pen = CanvasRenderingContext2D

function write(pen: Pen, text: string, x: number, y: number, size: number, most: number, align: CanvasTextAlign = 'center'): void {
  pen.font = `bold ${size}px "Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif`
  pen.textAlign = align
  pen.fillText(text, x, y, most)
}

/** The number of a prefectural road, in its hexagon. */
function drawRoute(pen: Pen, route: number, x: number, y: number, radius: number): void {
  const { blue, white } = guideSettings
  pen.beginPath()
  for (let k = 0; k < 6; k++) pen.lineTo(x + radius * Math.cos((k * Math.PI) / 3), y + 0.92 * radius * Math.sin((k * Math.PI) / 3))
  pen.closePath()
  pen.fillStyle = blue
  pen.fill()
  pen.strokeStyle = white
  pen.lineWidth = radius * 0.13
  pen.stroke()
  pen.fillStyle = white
  write(pen, '県道', x, y - radius * 0.5, radius * 0.38, radius)
  write(pen, `${route}`, x, y + radius * 0.16, radius * 0.85, radius * 1.4)
}

/** Draws a board in metres, from its top left corner. */
function drawBoard(pen: Pen, { route, arms, places }: Guide, [width, height]: [number, number]): void {
  const { blue, white, letters, distances } = guideSettings
  pen.fillStyle = blue
  pen.fillRect(0, 0, width, height)
  pen.strokeStyle = pen.fillStyle = white
  pen.lineWidth = 0.035
  pen.strokeRect(0.06, 0.06, width - 0.12, height - 0.12)
  pen.textBaseline = 'middle'

  if (places) {
    const left = route ? 0.95 : 0.2
    if (route) drawRoute(pen, route, 0.52, height / 2, 0.33)
    places.forEach(({ name, latin, km }, i) => {
      const y = distances.margin + (i + 0.5) * distances.line
      write(pen, name, left, y - 0.09, letters * 1.15, width - left - 0.85, 'left')
      write(pen, latin, left, y + 0.13, letters * 0.6, width - left - 0.85, 'left')
      write(pen, `${km}`, width - 0.5, y, letters * 1.5, 0.5, 'right')
      write(pen, 'km', width - 0.46, y + 0.05, letters * 0.8, 0.3, 'left')
    })
    return
  }

  // Where one comes from is at the bottom, and each way goes up, left or right from the crossing.
  const [x, y] = [width / 2, 1.42]
  const ends = { ahead: [0, -0.42], left: [-0.48, 0], right: [0.48, 0] } as const
  const arrow = ([dx, dy]: readonly [number, number]) => {
    const size = Math.hypot(dx, dy)
    const [ux, uy] = [dx / size, dy / size]
    pen.lineWidth = 0.13
    pen.beginPath()
    pen.moveTo(x, y)
    pen.lineTo(x + dx, y + dy)
    pen.stroke()
    pen.beginPath()
    for (const [along, across] of [[0.2, 0], [-0.02, 0.17], [-0.02, -0.17]] as const) pen.lineTo(x + dx + ux * along - uy * across, y + dy + uy * along + ux * across)
    pen.fill()
  }
  pen.fillRect(x - 0.065, y - 0.065, 0.13, height - y - 0.1)
  for (const { turn } of arms!) arrow(ends[turn])
  for (const { turn, route: number, places: names } of arms!) {
    const middle = { ahead: x, left: 0.43, right: width - 0.43 }[turn]
    if (turn === 'ahead') {
      const all = names.map(({ name }) => name).join('・')
      if (number) drawRoute(pen, number, 0.42, 0.42, 0.24)
      pen.fillStyle = white
      write(pen, all, x + (number ? 0.2 : 0), 0.32, letters, width - (number ? 1 : 0.4))
      write(pen, names.map(({ latin }) => latin).join(' / '), x + (number ? 0.2 : 0), 0.52, letters * 0.55, width - (number ? 1 : 0.4))
      continue
    }
    names.forEach(({ name, latin }, i) => {
      const top = y + (i - names.length + 1) * 0.4 - (names.length > 1 ? 0 : 0.05)
      write(pen, name, middle, top - 0.08, letters, 0.68)
      write(pen, latin, middle, top + 0.09, letters * 0.5, 0.7)
    })
    if (number) drawRoute(pen, number, middle, y + 0.41, 0.2)
    pen.fillStyle = white
  }
}

/** The boards side by side in one picture: { map, areas }, an area being the left, bottom, right and top of a board, from 0 to 1. */
function print(guides: Guide[]): { map: CanvasTexture; areas: [number, number, number, number][] } {
  const { pixels } = guideSettings
  let [left, top, tallest] = [0, 0, 0]
  const spots = guides.map((guide) => {
    const [width, height] = sizeOf(guide).map((size) => Math.ceil(size * pixels) + 4) as [number, number]
    if (left + width > ATLAS) [left, top, tallest] = [0, top + tallest, 0]
    const spot = [left, top] as const
    left += width
    tallest = Math.max(tallest, height)
    return spot
  })
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS
  canvas.height = Math.max(1, top + tallest)
  const pen = canvas.getContext('2d')!
  const areas = guides.map((guide, i): [number, number, number, number] => {
    const [x, y] = spots[i]!
    const size = sizeOf(guide)
    pen.setTransform(pixels, 0, 0, pixels, x + 2, y + 2)
    drawBoard(pen, guide, size)
    return [(x + 2) / ATLAS, 1 - (y + 2 + size[1] * pixels) / canvas.height, (x + 2 + size[0] * pixels) / ATLAS, 1 - (y + 2) / canvas.height]
  })
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return { map, areas }
}

/** The direction signs, and what each one is made of. */
export function createGuides(tracks: Track[], guides: Guide[]): { root: Group; parts: PolePart[][] } {
  const root = new Group()
  const parts: PolePart[][] = guides.map(() => [])
  if (!guides.length) return { root, parts }
  const { clearance, arm, glow } = guideSettings
  const places = placeGuides(tracks, guides)
  const steel = new MeshLambertMaterial({ color: 0x8d9498, dithering: true })
  const { map, areas } = print(guides)
  const front = shineAtNight(new MeshLambertMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: glow }))
  const reach = arm + guideSettings.junction.width * 0.8
  const mast = mergeGeometries([
    new CylinderGeometry(0.09, 0.12, clearance + 3, 8).translate(0, (clearance + 1) / 2, 0),
    ...[0.45, 1.1].map((height) => new BoxGeometry(reach, 0.09, 0.09).translate(reach / 2, clearance + height, 0)),
  ])
  const masts = new InstancedMesh(mast, steel, guides.length)
  const backs = new InstancedMesh(new BoxGeometry(1, 1, THICK), steel, guides.length)
  root.add(masts, backs)
  guides.forEach((guide, i) => {
    const [width, height] = sizeOf(guide)
    const middle = places[i]!.clone().multiply(new Matrix4().makeTranslation(arm + width / 2, clearance + height / 2, 0.1))
    masts.setMatrixAt(i, places[i]!)
    backs.setMatrixAt(i, middle.clone().scale(new Vector3(width, height, 1)))
    // Its own shape, for its own part of the picture: the graphics card skips the boards out of sight.
    const shape = new PlaneGeometry(width, height).translate(0, 0, THICK / 2 + 0.03)
    const [left, bottom, right, top] = areas[i]!
    const uv = shape.getAttribute('uv')
    for (let k = 0; k < uv.count; k++) uv.setXY(k, left + (right - left) * uv.getX(k), bottom + (top - bottom) * uv.getY(k))
    const board = new InstancedMesh(shape, front, 1)
    board.setMatrixAt(0, middle)
    root.add(board)
    parts[i]!.push({ mesh: masts, index: i }, { mesh: backs, index: i }, { mesh: board, index: 0 })
  })
  return { root, parts }
}
