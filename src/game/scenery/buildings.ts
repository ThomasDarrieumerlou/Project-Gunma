import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshLambertMaterial,
  RepeatWrapping,
  ShapeUtils,
  SRGBColorSpace,
  Vector2,
} from 'three'
import { shineAtNight } from '../lighting/Lighting'
import type { Building } from '../track'
import type { Plan } from './plots'
import { holdSnow } from './surfaces'

const BLOCK = 160 // metres per mesh
const FLOOR = 3 // metres, also the width of a window bay
const WINDOWS = 16 // bays in the texture, both ways
const FOOTING = 2 // walls go down this far, for sloping ground
const PITCHED = 260 // largest roof with slopes, in square metres
const WOOD = [0x8a7f70, 0x9a9388, 0x6f665c, 0xa39c90, 0x7a7d80]
const CONCRETE = [0xa8a59d, 0x8f9194, 0xb5ad9f, 0x9a8f86]
const ROOFS = [0x3f4348, 0x48433f, 0x3d484c]

/** Outlines and materials are real. Windows, colours and roofs are made up. */
export function planBuildings(buildings: Building[]): Plan {
  if (!buildings.length) return { plots: [] }
  const walls = shineAtNight(
    new MeshLambertMaterial({
      vertexColors: true,
      emissive: 0xffffff,
      emissiveIntensity: 0.9,
      emissiveMap: createWindows(),
      dithering: true,
    }),
  )
  const roofs = holdSnow(new MeshLambertMaterial({ vertexColors: true, flatShading: true, dithering: true }), [0.3, 0.6], 0.95)

  const blocks = Map.groupBy(buildings, ({ outline: [corner] }) => corner!.map((v) => Math.floor(v / BLOCK)).join())
  const plots = [...blocks.values()].map((block) => {
    const [x, z] = block[0]!.outline[0]!
    return {
      x, z,
      build: () => {
        const wall = new Surface()
        const roof = new Surface()
        block.forEach((building) => addBuilding(building, wall, roof))
        const outside = new Mesh(wall.build(), walls)
        outside.userData.solid = 'wall'
        return [outside, new Mesh(roof.build(), roofs)]
      },
    }
  })
  return { plots, materials: [walls, roofs] }
}

/** Loose triangles with a colour and a texture position per corner. */
class Surface {
  private readonly positions: number[] = []
  private readonly colors: number[] = []
  private readonly uvs: number[] = []

  add(corner: [x: number, y: number, z: number], color: Color, u = 0, v = 0): void {
    this.positions.push(...corner)
    this.colors.push(color.r, color.g, color.b)
    this.uvs.push(u, v)
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2))
    geometry.computeVertexNormals()
    return geometry
  }
}

function addBuilding({ outline, ground, height, solid }: Building, wall: Surface, roof: Surface): void {
  const [firstX, firstZ] = outline[0]!
  const seed = Math.abs(Math.round(firstX * 7 + firstZ * 13)) // the same look on every run
  const pick = (colors: number[]) => new Color(colors[seed % colors.length]!)
  const paint = pick(solid ? CONCRETE : WOOD)
  const tiles = pick(ROOFS)
  const top = ground + height
  const bottom = ground - FOOTING

  let along = (seed % WINDOWS) * FLOOR
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length]!
    const length = Math.hypot(bx - ax, bz - az)
    const bays = Math.max(1, Math.round(length / FLOOR))
    const [u0, u1] = [along / FLOOR / WINDOWS, (along / FLOOR + bays) / WINDOWS]
    const [v0, v1] = [-FOOTING / FLOOR / WINDOWS, height / FLOOR / WINDOWS]
    along += bays * FLOOR
    wall.add([ax, bottom, az], paint, u0, v0)
    wall.add([ax, top, az], paint, u0, v1)
    wall.add([bx, bottom, bz], paint, u1, v0)
    wall.add([bx, bottom, bz], paint, u1, v0)
    wall.add([ax, top, az], paint, u0, v1)
    wall.add([bx, top, bz], paint, u1, v1)
  })

  const contour = outline.map(([x, z]) => new Vector2(x, z))
  if (!solid && Math.abs(ShapeUtils.area(contour)) < PITCHED) {
    const x = contour.reduce((sum, p) => sum + p.x, 0) / contour.length
    const z = contour.reduce((sum, p) => sum + p.y, 0) / contour.length
    outline.forEach(([ax, az], i) => {
      const [bx, bz] = outline[(i + 1) % outline.length]!
      roof.add([ax, top, az], tiles)
      roof.add([x, top + 1.8, z], tiles)
      roof.add([bx, top, bz], tiles)
    })
    return
  }
  for (const face of ShapeUtils.triangulateShape(contour, [])) {
    for (const k of [face[0]!, face[2]!, face[1]!]) roof.add([contour[k]!.x, top, contour[k]!.y], tiles)
  }
}

/** Lit windows by night, one bay per texture square. */
function createWindows(): CanvasTexture {
  const size = 32
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * WINDOWS
  const context = canvas.getContext('2d')!
  context.fillStyle = '#000'
  context.fillRect(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < WINDOWS * WINDOWS; i++) {
    const chance = ((i * 7919 + 131) % 1009) / 1009 // scattered, and the same on every run
    context.fillStyle = chance < 0.22 ? '#ffc46b' : chance < 0.3 ? '#cfe0ff' : '#0a0e16'
    context.fillRect((i % WINDOWS) * size + 9, Math.floor(i / WINDOWS) * size + 8, 14, 13)
  }
  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
