import { BoxGeometry, CanvasTexture, CylinderGeometry, IcosahedronGeometry, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SphereGeometry, SRGBColorSpace, type BufferGeometry, type Material } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { ClutterKind } from '../clutter/settings'
import { shineAtNight } from '../lighting/Lighting'
import { painted } from './painted'

const COLORS = { orange: 0xe2571b, white: 0xe4e4de, yellow: 0xe8b10c, black: 0x17181a, steel: 0x8b9095, bark: 0x4a3d30, leaf: 0x46602c, stone: 0x6d6c67 }
const BOARD = 256 // pixels
const GLOW = 0.4 // reflective bands and notices show up before the headlights are close

interface Piece {
  geometry: BufferGeometry
  material: Material
}
export type ClutterModels = Record<ClutterKind, Piece[]> & {
  /** Lamps and arrows of the road works. */
  blink: (isOn: boolean) => void
}

const box = (width: number, height: number, depth: number, x: number, y: number, z: number, color: number) => painted(new BoxGeometry(width, height, depth).translate(x, y, z), color)
const merge = (...shapes: BufferGeometry[]) => mergeGeometries(shapes.map((shape) => (shape.index ? shape.toNonIndexed() : shape)))

/** An orange cone with two white bands, 70 cm high. */
function cone(): BufferGeometry {
  const [height, foot, top] = [0.7, 0.14, 0.03]
  const radiusAt = (y: number) => foot + ((top - foot) * y) / height
  const ring = (from: number, to: number, color: number) => painted(new CylinderGeometry(radiusAt(to), radiusAt(from), to - from, 10, 1, to < height).translate(0, (from + to) / 2, 0), color)
  return merge(box(0.36, 0.03, 0.36, 0, 0.015, 0, COLORS.black), ring(0.03, 0.26, COLORS.orange), ring(0.26, 0.38, COLORS.white), ring(0.38, 0.48, COLORS.orange), ring(0.48, 0.58, COLORS.white), ring(0.58, height, COLORS.orange))
}

/** Two planks in yellow and black on folding legs. */
function barricade(): BufferGeometry {
  const planks = [0.45, 0.75].flatMap((y) => Array.from({ length: 6 }, (_, k) => box(0.2, 0.16, 0.03, -0.5 + 0.2 * k, y, 0.02, k % 2 ? COLORS.black : COLORS.yellow)))
  const legs = [-0.5, 0.5].flatMap((x) => [-0.22, 0.22].map((lean) => box(0.04, 0.95, 0.04, 0, 0.45, 0, COLORS.steel).rotateX(-lean).translate(x, 0, -lean)))
  return merge(...planks, ...legs)
}

function frame(width: number, top: number): BufferGeometry {
  return merge(...[-1, 1].map((side) => box(0.05, top, 0.05, (side * width) / 2.4, top / 2, -0.03, COLORS.steel)), box(width, 0.05, 0.5, 0, 0.03, 0, COLORS.steel))
}

function print(draw: (ctx: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = BOARD
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** 工事中, road works, and 徐行, go slowly, on a yellow board. */
const drawNotice = (ctx: CanvasRenderingContext2D) => {
  ctx.fillStyle = '#f2b600'
  ctx.fillRect(0, 0, BOARD, BOARD)
  ctx.fillStyle = '#151515'
  for (let k = -1; k < 10; k++) {
    ctx.beginPath()
    for (const [x, y] of [[30 * k, 30], [30 * k + 15, 30], [30 * k + 35, 0], [30 * k + 20, 0]] as const) ctx.lineTo(x, y)
    ctx.fill()
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = 'bold 78px "Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif'
  ctx.fillText('工事中', BOARD / 2, 98)
  ctx.fillStyle = '#c8102e'
  ctx.fillText('徐 行', BOARD / 2, 196)
}

/** Lamps in the shape of an arrow to the right: the closed lane is on the left of those who come. */
const drawArrow = (ctx: CanvasRenderingContext2D) => {
  ctx.fillStyle = '#0c0d0f'
  ctx.fillRect(0, 0, BOARD, BOARD)
  ctx.fillStyle = '#ffb020'
  const dot = (x: number, y: number) => {
    ctx.beginPath()
    ctx.arc(x, y, 10, 0, 2 * Math.PI)
    ctx.fill()
  }
  for (let k = 0; k < 7; k++) dot(38 + 30 * k, 128)
  for (let k = 1; k < 4; k++) for (const side of [-1, 1]) dot(218 - 28 * k, 128 + 28 * k * side)
}

/** A bough with a few twigs and leaves, 1.6 m long. */
function branch(): BufferGeometry {
  const stick = (length: number, radius: number, angle: number, x: number, z: number) =>
    painted(new CylinderGeometry(radius * 0.5, radius, length, 5).rotateZ(Math.PI / 2).translate(-length / 2, 0, 0).rotateY(angle).translate(x, 0.05, z), COLORS.bark)
  const leaves = ([[-0.75, 0.05], [-0.45, 0.42], [-0.15, -0.36], [-0.95, -0.15]] as const).map(([x, z], k) => painted(new IcosahedronGeometry(0.2 + 0.03 * k, 0).scale(1, 0.35, 1).rotateY(k).translate(x, 0.08, z), COLORS.leaf))
  return merge(stick(1.6, 0.045, 0, 0.8, 0), stick(0.6, 0.025, 0.8, 0.1, 0), stick(0.6, 0.025, -0.7, 0.35, 0), ...leaves)
}

function stone(size: number): BufferGeometry {
  const shape = new IcosahedronGeometry(size, 0).scale(1.2, 0.8, 0.95).rotateZ(0.3)
  return painted(shape.translate(0, size * 0.6, 0), COLORS.stone)
}

/** What each thing is made of. The shapes stand on their foot and look towards z. */
export function createClutterModels(): ClutterModels {
  const plain = new MeshLambertMaterial({ vertexColors: true, flatShading: true, dithering: true })
  const lamp = new MeshBasicMaterial({ color: 0xff3018 })
  const [notice, arrow] = typeof document === 'undefined' ? [null, null] : [print(drawNotice), print(drawArrow)] // no picture in the tests
  const board = shineAtNight(new MeshLambertMaterial({ map: notice, emissiveMap: notice, emissive: 0xffffff, emissiveIntensity: GLOW }))
  const lit = new MeshBasicMaterial({ map: arrow })
  const lamps = mergeGeometries([-0.5, 0.5].map((x) => new SphereGeometry(0.06, 8, 6).translate(x, 0.95, 0)))
  return {
    branch: [{ geometry: branch(), material: plain }],
    stone: [{ geometry: stone(0.11), material: plain }],
    rock: [{ geometry: stone(0.3), material: plain }],
    cone: [{ geometry: cone(), material: plain }],
    barricade: [{ geometry: barricade(), material: plain }, { geometry: lamps, material: lamp }],
    arrow: [{ geometry: frame(1.1, 1.5), material: plain }, { geometry: new PlaneGeometry(1.1, 1.1).translate(0, 1.05, 0.02), material: lit }],
    notice: [{ geometry: frame(0.7, 1.2), material: plain }, { geometry: new PlaneGeometry(0.75, 0.75).translate(0, 0.95, 0.02), material: board }],
    blink: (isOn) => {
      lamp.color.setHex(isOn ? 0xff3018 : 0x3a0f0a)
      lit.color.setScalar(isOn ? 1 : 0.15)
    },
  }
}
