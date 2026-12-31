import { BufferGeometry, CanvasTexture, Float32BufferAttribute, Mesh, MeshLambertMaterial, SRGBColorSpace } from 'three'
import type { Pavement } from '../pavement'
import { PARKING } from '../roadStandards'
import type { Parking, Stall } from '../track'
import { createPaint } from './paint'
import type { Plan } from './plots'
import { createRoadPaint } from './surfaces'
import { paintSettings } from './surfaceSettings'
import { drawWheelchair } from './wheelchair'

const STEP = 0.5 // metres between two points of a line: it follows the ground
const BLUE = '#1f5fa8'
const PIXELS = 128
const MARK = 0.03 // metres over the asphalt

type Point = [x: number, y: number, z: number]

/** The stalls painted on the car parks. */
export function planParkings(parkings: Parking[], pavement: Pavement): Plan {
  const white = createRoadPaint(paintSettings.white)
  const reserved = parkings.some(({ stalls }) => stalls.some(({ isDisabled }) => isDisabled)) ? new MeshLambertMaterial({ map: printMark(), dithering: true }) : null
  const plots = parkings.filter(({ stalls }) => stalls.length).map(({ stalls }) => ({
    x: stalls[0]!.at[0],
    z: stalls[0]!.at[2],
    *build() {
      const lines = new Map<string, Point[]>()
      for (const stall of stalls) {
        for (const [from, to] of sidesOf(stall)) {
          const key = [from, to].flat().map((value) => Math.round(value * 5)).join() // two stalls side by side share a line
          if (!lines.has(key)) lines.set(key, follow(pavement, from, to, stall.at[1]))
        }
        if (stall.isDisabled && reserved) yield new Mesh(createMark(stall, pavement), reserved)
      }
      if (lines.size) yield new Mesh(createPaint([...lines.values()], PARKING.line), white)
    },
  }))
  return { plots, materials: reserved ? [white, reserved] : [white] }
}

/** A spot of a stall: metres towards its open end, and to its right. */
const spotIn = ({ at: [x, , z], angle }: Stall, ahead: number, right: number): [number, number] => [
  x + Math.cos(angle) * ahead - Math.sin(angle) * right,
  z + Math.sin(angle) * ahead + Math.cos(angle) * right,
]

/** Both sides, and the line between two rows that are back to back. */
function sidesOf(stall: Stall): [[number, number], [number, number]][] {
  const [length, half] = [PARKING.stall.length / 2, stall.width / 2]
  const sides = [-half, half].map((right): [[number, number], [number, number]] => [spotIn(stall, -length, right), spotIn(stall, length, right)])
  return stall.isInner ? [...sides, [spotIn(stall, -length, -half), spotIn(stall, -length, half)]] : sides
}

function follow(pavement: Pavement, [ax, az]: [number, number], [bx, bz]: [number, number], level: number): Point[] {
  const count = Math.ceil(Math.hypot(bx - ax, bz - az) / STEP)
  return Array.from({ length: count + 1 }, (_, k) => {
    const [x, z] = [ax + ((bx - ax) * k) / count, az + ((bz - az) * k) / count]
    return [x, pavement.groundAt(x, z)?.height ?? level, z]
  })
}

/** A blue square with a wheelchair, that follows the ground. */
function createMark(stall: Stall, pavement: Pavement): BufferGeometry {
  const size = stall.width - 1
  const count = 4
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  for (let i = 0; i <= count; i++) {
    for (let k = 0; k <= count; k++) {
      const [x, z] = spotIn(stall, (i / count - 0.5) * size, (k / count - 0.5) * size)
      positions.push(x, (pavement.groundAt(x, z)?.height ?? stall.at[1]) + MARK, z)
      uvs.push(1 - k / count, 1 - i / count) // read from the aisle
      const a = i * (count + 1) + k
      if (i < count && k < count) indices.push(a, a + 1, a + count + 1, a + 1, a + count + 2, a + count + 1)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function printMark(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = PIXELS
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = BLUE
  ctx.fillRect(0, 0, PIXELS, PIXELS)
  drawWheelchair(ctx, PIXELS)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
