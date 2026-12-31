import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type BufferGeometry, type Material } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { shineAtNight } from '../lighting/Lighting'
import type { Station } from '../stations'
import { painted } from './painted'

const COLORS = { wall: 0xd9d6cc, roof: 0xe8e6df, band: 0x1f7a78, steel: 0x8f959a, pump: 0xe2572a, island: 0xa9a7a0, dark: 0x202326 }
const BURIED = 0.6 // metres: the ground of a plot is not quite flat
const CANOPY = { height: 4.5, thick: 0.45, depth: 5.4, side: 1.6 }
const SHOP = { width: 8.4, height: 3.1, depth: 3.8 }
const ISLAND = 4.6 // metres from the front of the plot to the middle of the pumps
const SIGN = { height: 6, width: 1.5, tall: 2.4, edge: 0.8 }

/** Metres above the ground of the light under a canopy. */
const LIGHT = CANOPY.height - 0.4

export type Draw = (ctx: CanvasRenderingContext2D, width: number, height: number) => void

export function print(width: number, height: number, draw: Draw): CanvasTexture | null {
  if (typeof document === 'undefined') return null // in the tests
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!, width, height)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

export const write = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, pixels: number, color: string) => {
  ctx.fillStyle = color
  ctx.font = `bold ${pixels}px "Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}

/** A made-up station: 給油 is refuelling, 整備 is repairs, then the prices of regular, premium and diesel. */
export const drawSign: Draw = (ctx, width, height) => {
  ctx.fillStyle = '#1f7a78'
  ctx.fillRect(0, 0, width, height)
  write(ctx, '給油・整備', width / 2, 52, 44, '#f6f4ec')
  ctx.fillStyle = '#f6f4ec'
  ctx.fillRect(12, 98, width - 24, height - 110)
  for (const [i, [name, price]] of ([['レギュラー', '168'], ['ハイオク', '179'], ['軽油', '148']] as const).entries()) {
    write(ctx, name, 82, 146 + 92 * i, 26, '#202326')
    write(ctx, price, 198, 146 + 92 * i, 52, '#c8361c')
  }
}

/** A window of the office on the left, the shutter of the workshop on the right. */
const drawFront: Draw = (ctx, width, height) => {
  ctx.fillStyle = '#d9d6cc'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#1f7a78'
  ctx.fillRect(0, 0, width, 34)
  ctx.fillStyle = '#ffe3ae'
  ctx.fillRect(24, 62, 150, 104)
  ctx.fillRect(190, 62, 62, height - 62)
  ctx.fillStyle = '#4a5054'
  for (const x of [96, 218]) ctx.fillRect(x, 62, 5, x === 96 ? 104 : height - 62)
  ctx.fillStyle = '#9da3a6'
  ctx.fillRect(290, 56, 200, height - 56)
  ctx.fillStyle = '#7f8588'
  for (let y = 62; y < height; y += 11) ctx.fillRect(290, y, 200, 3)
  write(ctx, '整備工場', 390, 18, 25, '#f6f4ec')
}

/** What shines at night on the shop: its windows only. */
const drawLit: Draw = (ctx, width, height) => {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#ffd894'
  ctx.fillRect(24, 62, 150, 104)
  ctx.fillRect(190, 62, 62, height - 62)
}

/** Canopy, pumps, shop and sign of each petrol station. Everything can be hit. */
export function createStations(stations: Station[]): Group {
  const group = new Group()
  if (!stations.length) return group
  const [sign, front, windows] = [print(256, 384, drawSign), print(512, 190, drawFront), print(512, 190, drawLit)]
  const plain = new MeshLambertMaterial({ vertexColors: true, dithering: true })
  const boards = shineAtNight(new MeshLambertMaterial({ map: sign, emissiveMap: sign, emissive: 0xffffff, emissiveIntensity: 0.35 }))
  const shop = shineAtNight(new MeshLambertMaterial({ map: front, emissiveMap: windows, emissive: 0xffffff, emissiveIntensity: 0.6 }))
  const tubes = shineAtNight(new MeshLambertMaterial({ color: 0xf4f6ff, emissive: 0xeaf2ff, emissiveIntensity: 1.6 }))

  for (const { frame, width, depth, spot } of stations) {
    const back = frame.clone().invert()
    const levelAt = (x: number, z: number) => spot(x, z).applyMatrix4(back).y
    /** Its corners go to the world at once: the scenery that never moves is drawn together. */
    const add = (shapes: BufferGeometry[], material: Material, isSolid = true) => {
      const mesh = new Mesh(mergeGeometries(shapes)!.applyMatrix4(frame), material)
      if (isSolid) mesh.userData.solid = 'wall'
      group.add(mesh)
    }
    const box = (size: [number, number, number], at: [number, number, number], color: number) => painted(new BoxGeometry(...size).translate(...at), color)

    const island = depth / 2 - ISLAND
    const floor = levelAt(0, island)
    const span = Math.min(13, width - 2 * CANOPY.side)
    const posts = [-0.32, 0.32].map((share) => share * span)
    const top = floor + CANOPY.height
    const shopZ = -depth / 2 + SHOP.depth / 2 + 0.2
    const shopFloor = levelAt(0, shopZ + SHOP.depth / 2)
    const wide = Math.min(SHOP.width, width - 1)
    const [signX, signZ] = [width / 2 - SIGN.edge, depth / 2 - SIGN.edge]
    const signFloor = levelAt(signX, signZ)

    add([
      box([span, CANOPY.thick, CANOPY.depth], [0, top + CANOPY.thick / 2, island + 0.4], COLORS.roof),
      box([span + 0.06, 0.16, CANOPY.depth + 0.06], [0, top + 0.1, island + 0.4], COLORS.band),
      box([span * 0.8, 0.16 + BURIED, 1], [0, floor + 0.08 - BURIED / 2, island], COLORS.island),
      ...posts.map((x) => box([0.26, CANOPY.height + BURIED, 0.26], [x, floor + (CANOPY.height - BURIED) / 2, island], COLORS.steel)),
      ...posts.flatMap((x) => {
        const pump = x * 0.45
        return [
          box([0.7, 1.35, 0.5], [pump, floor + 0.83, island], COLORS.pump),
          box([0.72, 0.32, 0.52], [pump, floor + 1.35, island], COLORS.dark),
          box([0.7, 0.14, 0.5], [pump, floor + 1.58, island], COLORS.roof),
        ]
      }),
      box([wide, SHOP.height + BURIED, SHOP.depth], [0, shopFloor + (SHOP.height - BURIED) / 2, shopZ], COLORS.wall),
      box([wide + 0.3, 0.16, SHOP.depth + 0.4], [0, shopFloor + SHOP.height + 0.08, shopZ], COLORS.roof),
      ...[-0.5, 0.5].map((z) => painted(new CylinderGeometry(0.06, 0.06, SIGN.height + BURIED, 8).translate(signX, signFloor + (SIGN.height - BURIED) / 2, signZ + z), COLORS.steel)),
      box([0.14, SIGN.tall, SIGN.width], [signX, signFloor + SIGN.height - SIGN.tall / 2, signZ], COLORS.dark),
    ].map((shape) => (shape.index ? shape.toNonIndexed() : shape)), plain)
    // The sign is read by those who come along the road, from both sides.
    const face = (side: -1 | 1) => new PlaneGeometry(SIGN.width - 0.08, SIGN.tall - 0.08).translate(0, 0, 0.08).rotateY((side * Math.PI) / 2)
    add([face(-1), face(1)].map((shape) => shape.translate(signX, signFloor + SIGN.height - SIGN.tall / 2, signZ)), boards, false)
    add([new PlaneGeometry(wide, SHOP.height).translate(0, shopFloor + SHOP.height / 2, shopZ + SHOP.depth / 2 + 0.02)], shop, false)
    add([-0.25, 0.25].map((share) => new BoxGeometry(span * 0.34, 0.05, 0.3).translate(share * span, top - 0.03, island + 0.4)), tubes, false)
  }
  return group
}

/** World positions of the light under each canopy. */
export const lightsOf = (stations: Station[]): Vector3[] => stations.map(({ spot, depth }) => spot(0, depth / 2 - ISLAND + 3).add(new Vector3(0, LIGHT, 0)))
