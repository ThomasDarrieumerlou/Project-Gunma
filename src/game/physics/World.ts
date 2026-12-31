import { Box3, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferAttribute, type BufferGeometry, type InterleavedBufferAttribute, type Object3D } from 'three'
import type JoltModule from 'jolt-physics'
import { Poles } from '../poles/Poles'
import { GuardRails } from '../rails/GuardRails'
import type { Terrain } from '../scenery/terrain'
import type { Guide, Track } from '../track'
import type { Jolt } from './jolt'
import type { Yielding } from './yielding'

/** What a body is made of. Scenery meshes carry it in `userData.solid`. */
export type Surface = 'road' | 'ground' | 'wall' | 'rail' | 'tree' | 'pole' | 'debris'

/** Grip of each surface. 1 leaves the tyres as they are in the vehicle file. */
const FRICTION: Record<Surface, number> = { road: 1, ground: 0.6, wall: 0.2, rail: 0.2, tree: 0.5, pole: 0.2, debris: 0.4 }
const SURFACES = Object.keys(FRICTION) as Surface[]

const STATIC = 0
export const MOVING = 1
const YIELDING = 2 // rails and poles
/** Of the wheels: a rail or a pole is not something to roll on. */
export const WHEEL = 3
/** Of a part that just came off: it goes through its car. */
const LOOSE = 4
const LAYERS = [STATIC, MOVING, YIELDING, WHEEL, LOOSE]
/** `mUserData` of the car. The other bodies have their surface there, and their id from ID_BITS up. */
export const CAR = 0xff
const ID_BITS = 8

const TRUNK_HEIGHT = 4
const TRUNK_RADIUS = 0.3
const POLE_HEIGHT = 3 // enough for any car
const BLOCK = 4 // heights compressed together, both ways
const TILE = 128 // points of the ground per body, both ways
const GROVE = 64 // metres: only the trees of the square around the car, and of the 8 around it, can be touched
/** Metres from the car. The scenery is solid up to `needed`, gets ready one piece per step up to `ready`, and leaves after `dropped`. */
const SOLID = { needed: 2 * GROVE, ready: 300, dropped: 400 }

export interface Scenery {
  terrain: Terrain
  tracks: Track[]
  /** Guard rails away from the roads. */
  rails?: [x: number, y: number, z: number][][]
  /** Direction signs. */
  guides?: Guide[]
  /** Only their meshes with `userData.solid` stop a car. More can come later: see `add`. */
  objects?: Object3D[]
  /** The guard rails wait until they are raised one by one. */
  isGradual?: boolean
}

/** The car against something. Read it at once: the next contact reuses it. */
export interface Touch {
  surface: Surface
  /** Which one, for the surfaces that count them. */
  id: number
  /** Towards the car. */
  normal: Vector3
  /** Middle of the contact. */
  point: Vector3
  /** Its corners. */
  points: Vector3[]
  isNew: boolean
}

/** Triangles made solid at once: more, and the picture would stop for a moment. */
const PIECE = 1000

/** Some triangles of the scenery, or a block of ground. */
interface Solid {
  box: Box3
  /** Gives nothing when there is no real triangle in it. */
  build: () => JoltModule.BodyID | null
  /** Null while it is far. */
  body: JoltModule.BodyID | null
  isReady: boolean
}

/** Everything a car can touch, in the physics engine. Metres and seconds, the same axes as the scene. */
export class World {
  readonly system: JoltModule.PhysicsSystem
  readonly bodies: JoltModule.BodyInterface
  /** Called while the world moves, for each thing the car body touches. False lets the car go through it. */
  onContact: (touch: Touch) => boolean = () => true
  readonly rails: GuardRails
  readonly poles: Poles
  private readonly physics: JoltModule.JoltInterface
  private readonly solids = new Set<Solid>()
  /** Next ones to get ready, the closest last. */
  private coming: Solid[] = []
  /** Feet of the trees in each square of the map. */
  private readonly groves = new Map<string, Vector3[]>()
  /** Those that can be touched. */
  private readonly standing = new Map<string, JoltModule.BodyID[]>()
  private grove = ''
  private readonly trunk: JoltModule.Shape
  private readonly touch: Touch = { surface: 'road', id: 0, normal: new Vector3(), point: new Vector3(), points: [], isNew: false }

  constructor(
    readonly jolt: Jolt,
    { terrain, tracks, rails, guides, objects = [], isGradual = false }: Scenery,
  ) {
    this.physics = new jolt.JoltInterface(this.createSettings())
    this.system = this.physics.GetPhysicsSystem()
    this.bodies = this.system.GetBodyInterface()
    this.listTerrain(terrain)
    this.trunk = this.createShape(new jolt.CylinderShapeSettings(TRUNK_HEIGHT / 2, TRUNK_RADIUS))
    this.trunk.AddRef() // or it goes away with the last tree around
    this.rails = new GuardRails(this, tracks, rails)
    if (!isGradual) this.rails.raiseAll()
    this.poles = new Poles(this, tracks, guides)
    for (const object of objects) this.add(object)
    this.system.OptimizeBroadPhase()
    this.listen()
  }

  /** Some more scenery. Gives what takes it away, once no car is around. */
  add(object: Object3D): () => void {
    const solids: Solid[] = []
    const trees = new Map<string, Vector3[]>()
    object.updateMatrixWorld(true)
    object.traverse((child) => {
      if (child instanceof InstancedMesh) this.listTrees(child, trees)
      else if (child instanceof Mesh) solids.push(...this.listSolids(child))
    })
    for (const solid of solids) this.solids.add(solid)
    for (const [key, feet] of trees) this.setGrove(key, [...(this.groves.get(key) ?? []), ...feet])
    this.grove = '' // looks again around the car at the next step
    return () => {
      for (const solid of solids) {
        this.setSolid(solid, false)
        this.solids.delete(solid)
      }
      this.coming = this.coming.filter((solid) => this.solids.has(solid))
      for (const [key, feet] of trees) {
        const gone = new Set(feet)
        this.setGrove(key, this.groves.get(key)!.filter((foot) => !gone.has(foot)))
      }
      this.grove = ''
    }
  }

  private setGrove(key: string, feet: Vector3[]): void {
    if (feet.length) this.groves.set(key, feet)
    else this.groves.delete(key)
    for (const body of this.standing.get(key) ?? []) this.remove(body)
    this.standing.delete(key)
  }

  /** Makes what is around a car solid, and forgets what is far. */
  follow(x: number, z: number): void {
    const [col, row] = [Math.floor(x / GROVE), Math.floor(z / GROVE)]
    const next = this.coming.pop()
    if (next) this.setSolid(next, true)
    if (this.grove === `${col},${row}`) return
    this.grove = `${col},${row}`
    const around = new Set([-1, 0, 1].flatMap((c) => [-1, 0, 1].map((r) => `${col + c},${row + r}`)))
    for (const [key, bodies] of this.standing) {
      if (around.has(key)) continue
      for (const body of bodies) this.remove(body)
      this.standing.delete(key)
    }
    for (const key of around) {
      if (!this.standing.has(key)) this.standing.set(key, (this.groves.get(key) ?? []).map((middle) => this.addStatic(this.trunk, 'tree', middle)))
    }
    this.followSolids(x, z)
  }

  /** The rest of the scenery around a spot. */
  private followSolids(x: number, z: number): void {
    const gaps = new Map([...this.solids].map((solid) => {
      const { min, max } = solid.box
      return [solid, Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.z - z, 0, z - max.z))]
    }))
    for (const [solid, gap] of gaps) {
      if (gap <= SOLID.needed) this.setSolid(solid, true)
      else if (gap > SOLID.dropped) this.setSolid(solid, false)
    }
    this.coming = [...this.solids].filter((solid) => !solid.isReady && gaps.get(solid)! <= SOLID.ready).sort((a, b) => gaps.get(b)! - gaps.get(a)!)
  }

  private setSolid(solid: Solid, isReady: boolean): void {
    if (solid.isReady === isReady) return
    solid.isReady = isReady
    if (isReady) solid.body = solid.build()
    else if (solid.body) this.remove(solid.body)
    if (!isReady) solid.body = null
  }

  step(dt: number): void {
    this.physics.Step(dt, 1)
  }

  dispose(): void {
    this.jolt.destroy(this.physics)
  }

  private createSettings(): JoltModule.JoltSettings {
    const { jolt } = this
    const settings = new jolt.JoltSettings()
    const pairs = new jolt.ObjectLayerPairFilterTable(LAYERS.length)
    pairs.EnableCollision(STATIC, MOVING)
    pairs.EnableCollision(MOVING, MOVING)
    pairs.EnableCollision(YIELDING, MOVING)
    pairs.EnableCollision(STATIC, LOOSE)
    pairs.EnableCollision(YIELDING, LOOSE)
    pairs.EnableCollision(STATIC, WHEEL)
    pairs.EnableCollision(MOVING, WHEEL)
    const layers = new jolt.BroadPhaseLayerInterfaceTable(LAYERS.length, LAYERS.length)
    for (const layer of LAYERS) layers.MapObjectToBroadPhaseLayer(layer, new jolt.BroadPhaseLayer(layer))
    settings.mObjectLayerPairFilter = pairs
    settings.mBroadPhaseLayerInterface = layers
    settings.mObjectVsBroadPhaseLayerFilter = new jolt.ObjectVsBroadPhaseLayerFilterTable(layers, LAYERS.length, pairs, LAYERS.length)
    settings.mMaxBodies = 32_768 // mostly poles
    settings.mMaxBodyPairs = settings.mMaxContactConstraints = 2048 // one car touches little, and the memory of the engine is fixed
    return settings
  }

  remove(body: JoltModule.BodyID): void {
    this.bodies.RemoveBody(body)
    this.bodies.DestroyBody(body)
    this.jolt.destroy(body)
  }

  poseOf(body: JoltModule.BodyID): { position: Vector3; rotation: Quaternion } {
    const at = this.bodies.GetPosition(body)
    const position = new Vector3(at.GetX(), at.GetY(), at.GetZ())
    const turn = this.bodies.GetRotation(body)
    return { position, rotation: new Quaternion(turn.GetX(), turn.GetY(), turn.GetZ(), turn.GetW()) }
  }

  /** What can give way, among all surfaces. */
  yielding(surface: Surface): Yielding | null {
    return surface === 'rail' ? this.rails : surface === 'pole' ? this.poles : null
  }

  /** Stands upright on `foot`. */
  addPole(radius: number, foot: Vector3, id: number): JoltModule.BodyID {
    const settings = new this.jolt.CylinderShapeSettings(POLE_HEIGHT / 2, radius, Math.min(0.05, radius / 2))
    const body = this.addStatic(this.createShape(settings), 'pole', middleOfPole(foot), undefined, id)
    this.jolt.destroy(settings)
    return body
  }

  movePole(body: JoltModule.BodyID, foot: Vector3): void {
    const { x, y, z } = middleOfPole(foot)
    const at = new this.jolt.RVec3(x, y, z)
    this.bodies.SetPosition(body, at, this.jolt.EActivation_DontActivate)
    this.jolt.destroy(at)
  }

  setTouchesCars(body: JoltModule.BodyID, isOn: boolean): void {
    this.bodies.SetObjectLayer(body, isOn ? MOVING : LOOSE)
  }

  /** A box that falls and gets pushed around. */
  addLoose(size: Vector3, mass: number, position: Vector3, rotation: Quaternion, velocity: Vector3, spin: Vector3): JoltModule.BodyID {
    const { jolt } = this
    const half = new jolt.Vec3(size.x / 2, size.y / 2, size.z / 2)
    const box = new jolt.BoxShapeSettings(half, Math.min(size.x, size.y, size.z) / 4)
    const at = new jolt.RVec3(position.x, position.y, position.z)
    const turn = new jolt.Quat(rotation.x, rotation.y, rotation.z, rotation.w)
    const settings = new jolt.BodyCreationSettings(this.createShape(box), at, turn, jolt.EMotionType_Dynamic, MOVING)
    settings.mOverrideMassProperties = jolt.EOverrideMassProperties_CalculateInertia
    settings.mMassPropertiesOverride.mMass = mass
    settings.mMotionQuality = jolt.EMotionQuality_LinearCast // thin, and thrown fast
    settings.mLinearVelocity.Set(velocity.x, velocity.y, velocity.z)
    settings.mAngularVelocity.Set(spin.x, spin.y, spin.z)
    settings.mFriction = FRICTION.debris
    settings.mUserData = SURFACES.indexOf('debris')
    const body = this.addBody(settings, jolt.EActivation_Activate)
    for (const object of [settings, box, half, at, turn]) jolt.destroy(object)
    return body
  }

  private addBody(settings: JoltModule.BodyCreationSettings, activation: JoltModule.EActivation): JoltModule.BodyID {
    return new this.jolt.BodyID(this.bodies.CreateAndAddBody(settings, activation).GetIndexAndSequenceNumber()) // the engine reuses the one it gives
  }

  private addStatic(shape: JoltModule.Shape, surface: Surface, position = new Vector3(), rotation = new Quaternion(), id = 0): JoltModule.BodyID {
    const { jolt } = this
    const at = new jolt.RVec3(position.x, position.y, position.z)
    const turn = new jolt.Quat(rotation.x, rotation.y, rotation.z, rotation.w)
    const settings = new jolt.BodyCreationSettings(shape, at, turn, jolt.EMotionType_Static, surface === 'rail' || surface === 'pole' ? YIELDING : STATIC)
    settings.mFriction = FRICTION[surface]
    settings.mUserData = SURFACES.indexOf(surface) | (id << ID_BITS)
    const body = this.addBody(settings, jolt.EActivation_DontActivate)
    for (const object of [settings, at, turn]) jolt.destroy(object)
    return body
  }

  private createShape(settings: JoltModule.ShapeSettings): JoltModule.Shape {
    const result = settings.Create()
    if (result.HasError()) throw new Error(`Physics shape: ${result.GetError().c_str()}`)
    return result.Get()
  }

  private listTerrain(terrain: Terrain): void {
    const { cell, originX, originZ, rows, cols } = terrain.layout
    for (let row = 0; row < rows - 1; row += TILE - 1) {
      for (let col = 0; col < cols - 1; col += TILE - 1) {
        const [left, top, size] = [originX + col * cell, originZ + row * cell, (TILE - 1) * cell]
        const box = new Box3(new Vector3(left, 0, top), new Vector3(left + size, 0, top + size))
        this.solids.add({ box, build: () => this.addGround(terrain, col, row), body: null, isReady: false })
      }
    }
  }

  private addGround(terrain: Terrain, col: number, row: number): JoltModule.BodyID {
    const { jolt } = this
    const { cell, originX, originZ } = terrain.layout
    const settings = new jolt.HeightFieldShapeSettings()
    settings.mSampleCount = TILE
    settings.mBlockSize = BLOCK
    settings.mScale.Set(cell, 1, cell)
    settings.mHeightSamples.resize(TILE * TILE)
    const first = jolt.getPointer(settings.mHeightSamples.data()) / 4
    terrain.writeHeights(jolt.HEAPF32.subarray(first, first + TILE * TILE), col, row, TILE, jolt.HeightFieldShapeConstantValues.prototype.cNoCollisionValue)
    // Turned by a quarter: the engine then cuts each square along the same diagonal as the drawing.
    const quarter = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    const body = this.addStatic(this.createShape(settings), 'ground', new Vector3(originX + col * cell, 0, originZ + (row + TILE - 1) * cell), quarter)
    jolt.destroy(settings)
    return body
  }

  private listSolids(mesh: Mesh): Solid[] {
    const surface = mesh.userData.solid as Surface | undefined
    const { index, attributes: { position } } = mesh.geometry as BufferGeometry
    if (!surface || !position) return []
    const solids: Solid[] = []
    const all = index?.array ?? Uint32Array.from({ length: position.count }, (_, i) => i)
    const place = mesh.matrixWorld.clone()
    const point = new Vector3()
    for (let from = 0; from < all.length; from += 3 * PIECE) {
      const corners = all.subarray(from, from + 3 * PIECE)
      const box = new Box3()
      for (const corner of corners) box.expandByPoint(point.fromBufferAttribute(position, corner))
      solids.push({ box: box.applyMatrix4(place), build: () => this.addPiece(surface, position, corners, place), body: null, isReady: false })
    }
    return solids
  }

  /** `corners`: index of the point of each corner, three per triangle. */
  private addPiece(surface: Surface, points: BufferAttribute | InterleavedBufferAttribute, corners: ArrayLike<number>, place: Matrix4): JoltModule.BodyID | null {
    const point = new Vector3()
    const used = new Map<number, number>()
    const spots: number[] = []
    const own = Array.from(corners, (corner) => {
      let at = used.get(corner)
      if (at === undefined) {
        used.set(corner, (at = used.size))
        spots.push(...point.fromBufferAttribute(points, corner).applyMatrix4(place))
      }
      return at
    })
    return this.addTriangles(new Float32Array(spots), own, surface)
  }

  /** `corners` are indices of points, three per triangle. The engine only sees the front of a triangle: a wall gets both. */
  addTriangles(points: Float32Array, corners: number[], surface: Surface, id?: number): JoltModule.BodyID | null {
    if (!corners.length) return null
    const { jolt } = this
    const isWall = surface === 'wall' || surface === 'rail'
    const count = corners.length / 3
    const vertices = new jolt.VertexList()
    vertices.resize(points.length / 3)
    const triangles = new jolt.IndexedTriangleList()
    triangles.resize(isWall ? 2 * count : count)
    jolt.HEAPF32.set(points, jolt.getPointer(vertices.at(0)) / 4)
    const start = jolt.getPointer(triangles.at(0)) / 4
    const stride = 5 // three corners, material, user data
    const memory = jolt.HEAPU32
    for (let i = 0; i < count; i++) {
      const [a, b, c] = [corners[3 * i]!, corners[3 * i + 1]!, corners[3 * i + 2]!]
      memory.set([a, b, c, 0, 0], start + i * stride)
      if (isWall) memory.set([a, c, b, 0, 0], start + (count + i) * stride)
    }
    const materials = new jolt.PhysicsMaterialList()
    const settings = new jolt.MeshShapeSettings(vertices, triangles, materials)
    settings.mBuildQuality = jolt.MeshShapeSettings_EBuildQuality_FavorBuildSpeed // loads faster, and one car asks for little
    settings.Sanitize() // drops flat triangles
    const body = this.addStatic(this.createShape(settings), surface, undefined, undefined, id)
    for (const object of [settings, materials, triangles, vertices]) jolt.destroy(object)
    return body
  }

  private listTrees(mesh: InstancedMesh, groves: Map<string, Vector3[]>): void {
    if (mesh.userData.solid !== 'tree') return
    const matrix = new Matrix4()
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, matrix)
      const middle = new Vector3().setFromMatrixPosition(matrix)
      middle.y += TRUNK_HEIGHT / 2
      const key = `${Math.floor(middle.x / GROVE)},${Math.floor(middle.z / GROVE)}`
      const grove = groves.get(key)
      if (grove) grove.push(middle)
      else groves.set(key, [middle])
    }
  }

  private listen(): void {
    const { jolt } = this
    const listener = new jolt.ContactListenerJS()
    const tell = (first: number, second: number, manifold: number, contact: number, isNew: boolean) => {
      const [a, b] = [first, second].map((pointer) => jolt.wrapPointer(pointer, jolt.Body)) as [JoltModule.Body, JoltModule.Body]
      const isCarFirst = Number(a.GetUserData()) === CAR
      if (!isCarFirst && Number(b.GetUserData()) !== CAR) return // debris on the ground
      const found = jolt.wrapPointer(manifold, jolt.ContactManifold)
      const { mWorldSpaceNormal: normal } = found
      const data = Number((isCarFirst ? b : a).GetUserData())
      const { touch } = this
      touch.surface = SURFACES[data & CAR]!
      touch.id = data >> ID_BITS
      touch.normal.set(normal.GetX(), normal.GetY(), normal.GetZ()).multiplyScalar(isCarFirst ? -1 : 1)
      touch.point.set(0, 0, 0)
      const count = found.mRelativeContactPointsOn1.size()
      for (let i = 0; i < count; i++) {
        const point = found.GetWorldSpaceContactPointOn1(i)
        touch.points[i] = new Vector3(point.GetX(), point.GetY(), point.GetZ())
        touch.point.addScaledVector(touch.points[i]!, 1 / count)
      }
      touch.points.length = count
      touch.isNew = isNew
      if (!this.onContact(touch)) jolt.wrapPointer(contact, jolt.ContactSettings).mIsSensor = true
    }
    listener.OnContactValidate = () => jolt.ValidateResult_AcceptAllContactsForThisBodyPair
    listener.OnContactAdded = (a, b, manifold, contact) => tell(a, b, manifold, contact, true)
    listener.OnContactPersisted = (a, b, manifold, contact) => tell(a, b, manifold, contact, false)
    listener.OnContactRemoved = () => {}
    this.system.SetContactListener(listener)
  }
}

const middleOfPole = ({ x, y, z }: Vector3) => new Vector3(x, y + POLE_HEIGHT / 2, z)
