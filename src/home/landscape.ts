// What is seen around the station of the main menu: the road, a real wood of the game, and mountains far away.
import { BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { NearTrees } from '../game/scenery/plants/NearTrees'
import { slenderOf, TREE_SHAPES, type TreeShape } from '../game/scenery/plants/treeShapes'
import { createAsphalt } from '../game/scenery/surfaces'

const REACH = 170 // metres: every tree has its real branches
const SHAPES: TreeShape[] = ['cedar', 'cedar', 'cedarFull', 'cedarOld', 'oak', 'maple', 'beech', 'zelkova']
/** Where trees stand: left, right, front, back, how many, then the height of the ground under them at the back. */
const WOODS = [
  [-48, 46, -20, -62, 95, 14],
  [-55, -14, 4, -20, 26, 2],
  [15, 55, 4, -20, 26, 2],
  [-60, 60, 34, 78, 85, -6],
] as const
/** Mountains: metres away, how high, their colour once blended with the sky. */
const RIDGES = [[430, 120, 0.45], [330, 70, 0.72]] as const

/** Always the same chance. */
function createRandom(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

export function createTrees(): NearTrees {
  const random = createRandom(77)
  const between = (from: number, to: number) => MathUtils.lerp(from, to, random())
  const places: Matrix4[] = []
  const looks: number[] = []
  for (const [left, right, front, back, count, rise] of WOODS) {
    for (let i = 0; i < count; i++) {
      const [x, z] = [between(left, right), between(front, back)]
      const shape = SHAPES[Math.floor(random() * SHAPES.length)]!
      const height = between(8, 17)
      const wide = height * slenderOf(shape) * between(0.9, 1.15)
      const ground = rise * MathUtils.smoothstep(Math.abs(z - front), 4, Math.abs(back - front))
      places.push(new Matrix4().compose(new Vector3(x, ground - 0.3, z), new Quaternion(), new Vector3(wide, height, wide)))
      looks.push(TREE_SHAPES.indexOf(shape), shape.startsWith('cedar') ? 0 : 255, Math.floor(between(60, 200)), 255)
    }
  }
  const wood = new InstancedMesh(new BufferGeometry(), new MeshBasicMaterial(), places.length)
  places.forEach((place, i) => wood.setMatrixAt(i, place))
  wood.instanceColor = new InstancedBufferAttribute(new Uint8Array(looks), 4, true)
  const trees = new NearTrees(REACH)
  trees.add(wood)
  return trees
}

export function createLandscape(horizon: Color): Group {
  const root = new Group()
  const flat = (width: number, depth: number, x: number, y: number, z: number, material: MeshLambertMaterial) => {
    const mesh = new Mesh(new PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(x, y, z), material)
    mesh.receiveShadow = true
    root.add(mesh)
  }
  flat(1200, 1200, 0, -0.12, 0, new MeshLambertMaterial({ color: 0x33401f, dithering: true }))
  const asphalt = createAsphalt()
  flat(24, 26, 0, 0, -0.5, asphalt) // forecourt
  flat(400, 8, 0, -0.03, 16.5, asphalt) // road
  const paint = new MeshLambertMaterial({ color: 0xd9d9d0 })
  for (const z of [13, 20]) flat(400, 0.15, 0, -0.022, z, paint)
  for (let x = -100; x < 100; x += 10) flat(5, 0.14, x, -0.022, 16.5, paint)

  // The banks behind the station and across the road, under the trees.
  const slope = (z: number, far: number, rise: number) => {
    const bank = new BufferGeometry()
    const [near, back] = z < far ? [-150, 150] : [150, -150]
    bank.setAttribute('position', new BufferAttribute(Float32Array.from([near, -0.1, z, near, rise, far, back, -0.1, z, back, -0.1, z, near, rise, far, back, rise, far].map((n) => n)), 3))
    bank.computeVertexNormals()
    root.add(new Mesh(bank, new MeshLambertMaterial({ color: 0x33401f, dithering: true, side: 2 })))
  }
  slope(-18, -64, 14)

  for (const [away, height, blend] of RIDGES) {
    const steps = 160
    const corners: number[] = []
    const top = (i: number) => {
      const at = (2 * Math.PI * (i % steps)) / steps
      const level = height * (0.55 + 0.25 * Math.sin(3 * at + away) + 0.14 * Math.sin(7 * at + 2) + 0.06 * Math.sin(19 * at) + 0.03 * Math.sin(41 * at + away))
      return [away * Math.cos(at), level, away * Math.sin(at)]
    }
    for (let i = 0; i < steps; i++) {
      const [a, b] = [top(i), top(i + 1)]
      const [c, d] = [[a[0]!, -20, a[2]!], [b[0]!, -20, b[2]!]]
      corners.push(...a, ...c, ...b, ...b, ...c, ...d)
    }
    const ridge = new BufferGeometry()
    ridge.setAttribute('position', new BufferAttribute(Float32Array.from(corners), 3))
    root.add(new Mesh(ridge, new MeshBasicMaterial({ color: new Color(0x0c1526).lerp(horizon, 1 - blend), side: 2, fog: false })))
  }
  return root
}
