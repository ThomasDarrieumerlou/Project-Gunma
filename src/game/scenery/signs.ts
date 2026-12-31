import {
  BackSide,
  CanvasTexture,
  CircleGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  MeshLambertMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
} from 'three'
import { shineAtNight } from '../lighting/Lighting'
import type { PolePart } from '../poles/Poles'
import type { Sign, Track } from '../track'
import { scatter } from './instances'
import { drawWheelchair } from './wheelchair'

const SIZE = 256 // pixels
const POLE_HEIGHT = 2.6
const BURIED = 1
const REACH = 400 // metres: further, a sign is one dot
const GLOW = 0.35 // a reflective sign shows up before the headlights are close

type Draw = (ctx: CanvasRenderingContext2D) => void

/** Paths go up from the bottom of the sign, on a 256 px square, for a road that turns right. */
const ARROWS = {
  bend: [[104, 196], [104, 128], [160, 72]],
  'double-bend': [[112, 204], [112, 164], [152, 128], [112, 96], [112, 60]],
  winding: [[112, 210], [112, 184], [150, 158], [106, 128], [150, 98], [120, 58]],
} as const

const fill = (ctx: CanvasRenderingContext2D, color: string) => {
  ctx.fillStyle = color
  ctx.fillRect(0, 0, SIZE, SIZE)
}

const write = (ctx: CanvasRenderingContext2D, text: string, y: number, pixels: number, color: string) => {
  ctx.fillStyle = color
  ctx.font = `bold ${pixels}px "Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, SIZE / 2, y)
}

const drawLimit = (limit: string): Draw => (ctx) => {
  fill(ctx, '#c8102e')
  ctx.fillStyle = '#f4f4f0'
  ctx.beginPath()
  ctx.arc(SIZE / 2, SIZE / 2, 100, 0, 2 * Math.PI)
  ctx.fill()
  write(ctx, limit, SIZE / 2 + 8, 128, '#123c8c')
}

const drawStop: Draw = (ctx) => {
  fill(ctx, '#c8102e')
  write(ctx, '止まれ', 100, 52, '#f4f4f0')
  write(ctx, 'STOP', 146, 28, '#f4f4f0')
}

/** A yellow diamond. Mirrored for a bend to the left. */
const drawBend = (path: readonly (readonly [number, number])[], isLeft: boolean): Draw => (ctx) => {
  fill(ctx, '#f2b600')
  if (isLeft) ctx.setTransform(-1, 0, 0, 1, SIZE, 0)
  ctx.strokeStyle = ctx.fillStyle = '#151515'
  ctx.lineWidth = 8
  ctx.beginPath()
  for (const [x, y] of [[128, 14], [242, 128], [128, 242], [14, 128]] as const) ctx.lineTo(x, y)
  ctx.closePath()
  ctx.stroke()
  ctx.lineWidth = 20
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (const [x, y] of path) ctx.lineTo(x, y)
  ctx.stroke()
  const [[ax, ay], [bx, by]] = [path.at(-2)!, path.at(-1)!]
  ctx.translate(bx, by)
  ctx.rotate(Math.atan2(by - ay, bx - ax))
  ctx.beginPath()
  for (const [x, y] of [[26, 0], [-10, -26], [-10, 26]] as const) ctx.lineTo(x, y)
  ctx.fill()
}

const drawChevron = (isLeft: boolean): Draw => (ctx) => {
  fill(ctx, '#151515')
  if (isLeft) ctx.setTransform(-1, 0, 0, 1, SIZE, 0)
  ctx.fillStyle = '#f2b600'
  ctx.beginPath()
  for (const [x, y] of [[50, 20], [130, 20], [214, 128], [130, 236], [50, 236], [134, 128]] as const) ctx.lineTo(x, y)
  ctx.fill()
}

const drawParking: Draw = (ctx) => {
  fill(ctx, '#1f4fa0')
  write(ctx, 'P', SIZE / 2 + 14, 210, '#f4f4f0')
}

const drawDisabled: Draw = (ctx) => {
  fill(ctx, '#1f4fa0')
  drawWheelchair(ctx, SIZE)
}

/** Blue disc, red ring and one red bar: no parking. */
const drawNoParking: Draw = (ctx) => {
  fill(ctx, '#c8102e')
  ctx.fillStyle = '#1f4fa0'
  ctx.beginPath()
  ctx.arc(SIZE / 2, SIZE / 2, 100, 0, 2 * Math.PI)
  ctx.fill()
  ctx.strokeStyle = '#c8102e'
  ctx.lineWidth = 26
  ctx.beginPath()
  ctx.moveTo(56, 56)
  ctx.lineTo(200, 200)
  ctx.stroke()
}

const drawBusStop: Draw = (ctx) => {
  fill(ctx, '#1f7a4a')
  ctx.fillStyle = '#f4f4f0'
  ctx.fillRect(0, 88, SIZE, 80)
  write(ctx, 'バス停', SIZE / 2 + 4, 60, '#1f7a4a')
}

/** Shape, height of its middle and drawing of each kind. Sizes are those of the Japanese signs for country roads. */
function design(kind: Sign['kind']): { shape: BufferGeometry; height: number; draw: Draw } {
  const isLeft = kind.endsWith('left')
  if (kind === 'stop') return { shape: new CircleGeometry(0.5, 3, -Math.PI / 2), height: 2.3, draw: drawStop }
  if (kind === 'parking') return { shape: new PlaneGeometry(0.6, 0.6), height: 2.3, draw: drawParking }
  if (kind === 'disabled') return { shape: new PlaneGeometry(0.4, 0.4), height: 1.4, draw: drawDisabled }
  if (kind === 'no-parking') return { shape: new CircleGeometry(0.3, 32), height: 2.3, draw: drawNoParking }
  if (kind === 'bus-stop') return { shape: new CircleGeometry(0.3, 32), height: 2.2, draw: drawBusStop }
  if (kind.startsWith('limit')) return { shape: new CircleGeometry(0.33, 32), height: 2.3, draw: drawLimit(kind.slice('limit-'.length)) }
  if (kind.startsWith('chevron')) return { shape: new PlaneGeometry(0.7, 0.7), height: 1.4, draw: drawChevron(isLeft) }
  const name = kind.slice(0, kind.lastIndexOf('-')) as keyof typeof ARROWS
  return { shape: new CircleGeometry(0.46, 4), height: 2.2, draw: drawBend(ARROWS[name], isLeft) }
}

function print(draw: Draw): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8 // mostly seen from the side
  return texture
}

/** Each sign stands on the ground, turned (z) towards the cars it is for. */
export const placeSigns = (tracks: Track[]): Matrix4[] =>
  tracks.flatMap((track) =>
    track.signs.map(({ at, side, facing, place }) => {
      const [dirX, dirZ] = track.directionAt(at)
      const up = new Vector3(0, 1, 0)
      const towards = place ? new Vector3(Math.cos(place.angle), 0, Math.sin(place.angle)) : new Vector3(-dirX * facing, 0, -dirZ * facing)
      return new Matrix4().makeBasis(up.clone().cross(towards), up, towards).setPosition(...(place?.at ?? track.standAt(at, side)))
    }),
  )

/** The road signs, and what each one is made of. */
export function createSigns(tracks: Track[]): { root: Group; parts: PolePart[][] } {
  const group = new Group()
  const metal = new MeshLambertMaterial({ color: 0x9aa0a4, dithering: true })
  const back = new MeshLambertMaterial({ color: 0x7c8286, side: BackSide, dithering: true })
  const signs = tracks.flatMap((track) => track.signs)
  const places = placeSigns(tracks)
  const parts: PolePart[][] = signs.map(() => [])

  const raise = (i: number, height: number, ahead: number) => places[i]!.clone().multiply(new Matrix4().makeTranslation(0, height, ahead))

  /** `which`: the signs that get this piece. */
  const add = (shape: BufferGeometry, material: MeshLambertMaterial, which: number[], placeOf: (i: number) => Matrix4) => {
    const { meshes, parts: placed } = scatter(shape, material, which.map(placeOf), REACH)
    placed.forEach((part, k) => parts[which[k]!]!.push(part))
    group.add(...meshes)
  }
  add(new CylinderGeometry(0.035, 0.035, 1, 8).translate(0, 0.5, 0), metal, [...signs.keys()], (i) => {
    const { kind } = signs[i]!
    const tall = kind.startsWith('chevron') || kind === 'disabled' ? 1.7 : POLE_HEIGHT
    return raise(i, -BURIED, 0).scale(new Vector3(1, tall + BURIED, 1))
  })

  for (const kind of new Set(signs.map((sign) => sign.kind))) {
    const { shape, height, draw } = design(kind)
    const map = print(draw)
    const front = shineAtNight(new MeshLambertMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: GLOW }))
    const same = signs.flatMap((sign, i) => (sign.kind === kind ? [i] : []))
    for (const material of [front, back]) add(shape, material, same, (i) => raise(i, height, 0.05))
  }
  return { root: group, parts }
}
