import {
  BoxGeometry, BufferAttribute, CanvasTexture, Color, CylinderGeometry, DirectionalLight, ExtrudeGeometry, Group, HemisphereLight, MathUtils, Matrix3, Matrix4, Mesh,
  MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Scene, Shape, SRGBColorSpace, TorusGeometry, Vector3, type BufferGeometry, type PerspectiveCamera, type WebGLRenderer,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Car } from '../car'
import { CABIN } from '../physics/chassis'
import type { VehicleSpec } from '../vehicles/spec'
import type { Glass } from '../view/ScreenPass'
import type { ScreenWeather } from '../view/ScreenWeather'

/** Inside any car. Metres and degrees, from the eyes of the driver or on the windscreen. */
export const cockpitSettings = {
  colors: { dash: 0x34373d, trim: 0x4a4e56, roof: 0x6a6c70, pillar: 0x3c3f45, rim: 0x1c1e22, metal: 0x8d939a, wiper: 0x0b0c0e },
  /** Below the eyes: top of the dashboard, then how far before them it ends. */
  dash: { below: 0.21, ahead: 0.5 },
  /** `turns`: degrees of the wheel at full lock. */
  wheel: { radius: 0.18, below: 0.34, ahead: 0.42, lean: 22, turns: 110, follows: 9 },
  dials: { radius: 0.062, gap: 0.14, below: 0.165, ahead: 0.62, topSpeed: 240, from: 135, sweep: 270, day: 0.85, night: 0.6 },
  /** Of the light outside, share that gets in: from the sky, then from the sun. */
  light: { sky: 1, sun: 0.4 },
  /** Where each one turns, across from the middle towards the driver and up the glass, and its length. Degrees they sweep. */
  wipers: { at: [[0.6, 0.03, 0.6], [0.02, 0.03, 0.56]], sweep: 100 },
}

const NEAR = 0.05 // the picture outside starts further, or far roads would flicker
const PIXELS = 256 // of a dial
const REST = 0.05 // radians: a wiper that lies flat still clears the frame

/** What it follows of the car. */
type Driven = Pick<Car, 'position' | 'rotation' | 'rpm' | 'speed'>

/** What the driver sees of the car, drawn over the picture of the road. Its windscreen gets wet, and is wiped. */
export class Cockpit {
  readonly glass: Glass
  private readonly scene = new Scene()
  /** In the place of the car. */
  readonly root = new Group()
  private readonly wheel = new Group()
  private readonly needles: { mesh: Group; read: (car: Driven) => number }[] = []
  private readonly wipers: Group[] = []
  private readonly sky = new HemisphereLight()
  private readonly sun = new DirectionalLight()
  private readonly faces: MeshBasicMaterial[] = []
  /** From the plane of the windscreen, x across and y up, to the car. */
  private readonly pane = new Matrix4()
  private readonly corner: Vector3

  constructor(private readonly spec: VehicleSpec) {
    const { length, width, height } = spec.dimensions
    const { eyes, cabin } = spec.look
    const at = ([along, up]: readonly number[]) => new Vector3(0, up! * height, (along! - 0.5) * length)
    const [foot, top] = [at(cabin[0]), at(cabin[1])]
    const half = (width * CABIN) / 2
    const up = top.clone().sub(foot)
    this.corner = new Vector3(half, up.length(), 0)
    up.normalize()
    const across = new Vector3(1, 0, 0)
    this.pane.makeBasis(across, up, across.clone().cross(up)).setPosition(foot)
    const side = Math.sign(eyes.across) || 1
    const { at: places, sweep } = cockpitSettings.wipers
    // Where they lie flat, they point away from the driver.
    this.glass = {
      toGlass: new Matrix3(), size: new Vector3(half, 0, this.corner.y), side: -side, sweep: MathUtils.degToRad(sweep) + REST,
      wipers: places.map(([x, y, reach]) => new Vector3(-x!, y!, reach!)),
    }
    const eye = new Vector3((eyes.across * width) / 2, eyes.up * height, (eyes.along - 0.5) * length)

    this.addShell(eye, foot, top, half)
    this.addWheel(eye)
    this.addDials(eye)
    this.addWipers()
    this.root.matrixAutoUpdate = false
    this.scene.add(this.root, this.sky, this.sun, this.sun.target)
  }

  /** `steer`: -1 (right) to 1 (left). `night`: 0 to 1. */
  update(car: Driven, steer: number, weather: Pick<ScreenWeather, 'swing'>, night: number, delta: number): void {
    const { wheel, dials } = cockpitSettings
    this.root.matrix.compose(car.position, car.rotation, ONE)
    this.wheel.rotation.z = MathUtils.damp(this.wheel.rotation.z, MathUtils.degToRad(steer * wheel.turns), wheel.follows, delta)
    for (const { mesh, read } of this.needles) {
      mesh.rotation.z = MathUtils.damp(mesh.rotation.z, MathUtils.degToRad(dials.from - dials.sweep * MathUtils.clamp(read(car), 0, 1)), 14, delta)
    }
    for (const arm of this.wipers) arm.rotation.z = this.angleOf(weather.swing)
    for (const face of this.faces) face.color.setScalar(MathUtils.lerp(dials.day, dials.night, night))
  }

  /** Where the glass is on the picture. After the camera moved. */
  aim(camera: PerspectiveCamera): void {
    camera.updateMatrixWorld()
    const m = projected.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.root.matrix).multiply(this.pane).elements
    // Of a flat thing, the depth is not needed: what remains can be turned round.
    this.glass.toGlass.set(m[0]!, m[4]!, m[12]!, m[1]!, m[5]!, m[13]!, m[3]!, m[7]!, m[15]!).invert()
  }

  /** Over what is drawn already. `sky` and `sun` light the outside. */
  draw(renderer: WebGLRenderer, camera: PerspectiveCamera, sky: HemisphereLight, sun: DirectionalLight): void {
    const { light } = cockpitSettings
    this.sky.color.copy(sky.color)
    this.sky.groundColor.copy(sky.groundColor)
    this.sky.intensity = sky.intensity * light.sky
    this.sun.color.copy(sun.color)
    this.sun.intensity = sun.intensity * light.sun
    this.sun.position.copy(sun.position)
    const { near } = camera
    camera.near = NEAR
    camera.updateProjectionMatrix()
    renderer.autoClear = false
    renderer.clearDepth()
    renderer.render(this.scene, camera)
    renderer.autoClear = true
    camera.near = near
    camera.updateProjectionMatrix()
  }

  /** Builds its shaders before it is seen. */
  compile(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    renderer.compile(this.scene, camera)
  }

  dispose(): void {
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return
      object.geometry.dispose()
      const material = object.material as MeshBasicMaterial
      material.map?.dispose()
      material.dispose()
    })
  }

  private angleOf(swing: number): number {
    const angle = REST + swing * (this.glass.sweep - REST)
    return this.glass.side > 0 ? angle : Math.PI - angle
  }

  /** Dashboard, doors, pillars, roof and inner mirror: one mesh. The door mirrors are those of the car itself. */
  private addShell(eye: Vector3, foot: Vector3, top: Vector3, half: number): void {
    const { colors, dash, dials } = cockpitSettings
    const { height, groundClearance } = this.spec.dimensions
    const parts: BufferGeometry[] = []
    const box = (size: [number, number, number], place: Vector3, color: number, turn = new Quaternion()) => parts.push(painted(new BoxGeometry(...size).applyQuaternion(turn).translate(...place.toArray()), color))
    /** From one spot to another, `thick` wide. */
    const bar = (from: Vector3, to: Vector3, thick: number, deep: number, color: number) => {
      const way = to.clone().sub(from)
      box([thick, way.length(), deep], from.clone().add(to).multiplyScalar(0.5), color, new Quaternion().setFromUnitVectors(UP, way.normalize()))
    }

    const deck = Math.max(eye.y - dash.below, foot.y)
    const edge = eye.z - dash.ahead
    const profile = new Shape()
    // Side view: x to the rear, y up.
    profile.moveTo(foot.z - 0.05, foot.y - 0.03)
    profile.lineTo(edge - 0.12, deck)
    profile.quadraticCurveTo(edge, deck, edge + 0.03, deck - 0.07)
    profile.lineTo(edge - 0.04, deck - 0.22)
    profile.lineTo(edge - 0.02, groundClearance + 0.15)
    profile.lineTo(foot.z - 0.05, groundClearance + 0.15)
    parts.push(painted(new ExtrudeGeometry(profile, { depth: 2 * half, bevelEnabled: false, curveSegments: 6 }).translate(0, 0, -half).rotateY(-Math.PI / 2), colors.dash))
    // A strip across it, vents, and the hood over the dials.
    box([2 * half - 0.1, 0.018, 0.02], new Vector3(0, deck - 0.12, edge + 0.012), colors.metal)
    for (const x of [-0.9, -0.18, 0.18, 0.9]) box([0.13, 0.05, 0.03], new Vector3(x * half, deck - 0.09, edge + 0.01), colors.rim)
    box([2 * dials.gap + 0.1, 0.02, 0.2], new Vector3(eye.x, eye.y - dials.below + dials.radius + 0.022, eye.z - dials.ahead + 0.02), colors.trim)
    box([2 * dials.gap + 0.1, 0.2, 0.01], new Vector3(eye.x, eye.y - dials.below - 0.02, eye.z - dials.ahead - 0.05), colors.rim) // behind them
    for (const side of [-1, 1]) box([0.02, 0.16, 0.2], new Vector3(eye.x + side * (dials.gap + 0.05), eye.y - dials.below - 0.01, eye.z - dials.ahead + 0.02), colors.trim)
    box([0.24, 0.5, 0.9], new Vector3(0, deck - 0.5, edge + 0.4), colors.trim) // between the seats

    const rear = eye.z + 0.6
    for (const side of [-1, 1]) {
      const x = side * half
      box([0.07, foot.y - groundClearance, rear - foot.z], new Vector3(x + side * 0.03, (foot.y + groundClearance) / 2 - 0.01, (rear + foot.z) / 2), colors.trim)
      bar(new Vector3(x, foot.y - 0.05, foot.z - 0.03), new Vector3(x * 0.98, top.y + 0.02, top.z), 0.05, 0.06, colors.pillar)
      bar(new Vector3(x * 0.98, top.y, top.z - 0.02), new Vector3(x * 0.98, top.y, rear), 0.06, 0.05, colors.pillar)
      bar(new Vector3(x, foot.y - 0.05, eye.z + 0.28), new Vector3(x * 0.98, top.y, eye.z + 0.24), 0.05, 0.12, colors.pillar)
    }
    box([2 * half, 0.03, rear - top.z], new Vector3(0, height - 0.035, (rear + top.z) / 2), colors.roof)
    const mirror = new Vector3(0, top.y - 0.09, top.z - 0.06)
    box([0.23, 0.065, 0.03], mirror, colors.rim)
    box([0.21, 0.05, 0.004], mirror.clone().add(new Vector3(0, 0, 0.017)), colors.metal)
    this.root.add(new Mesh(mergeGeometries(parts), new MeshLambertMaterial({ vertexColors: true, dithering: true })))
  }

  private addWheel(eye: Vector3): void {
    const { wheel: { radius, below, ahead, lean }, colors } = cockpitSettings
    const spokes = [0, Math.PI, -Math.PI / 2].map((angle) => painted(new BoxGeometry(radius, 0.032, 0.012).translate(radius / 2, 0, -0.01).rotateZ(angle), colors.trim))
    const geometry = mergeGeometries([
      painted(new TorusGeometry(radius, 0.0155, 10, 40), colors.rim),
      painted(new BoxGeometry(0.016, 0.033, 0.033).translate(0, radius, 0), 0xa02018), // which way is straight ahead
      painted(new CylinderGeometry(0.05, 0.058, 0.035, 20).rotateX(Math.PI / 2).translate(0, 0, -0.005), colors.trim),
      ...spokes,
    ])
    this.wheel.add(new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true, dithering: true })))
    const column = new Group()
    column.position.set(eye.x, eye.y - below, eye.z - ahead)
    column.rotation.x = -MathUtils.degToRad(lean)
    column.add(this.wheel)
    this.root.add(column)
  }

  private addDials(eye: Vector3): void {
    const { radius, gap, below, ahead, topSpeed } = cockpitSettings.dials
    const { maxRpm } = this.spec.physics.engine
    const thousands = Math.ceil(maxRpm / 1000) + 1
    const dials = [
      { side: -1, marks: thousands, label: (i: number) => `${i}`, unit: 'x1000 tr/min', red: maxRpm / 1000 / thousands, read: ({ rpm }: Driven) => rpm / 1000 / thousands },
      { side: 1, marks: topSpeed / 20, label: (i: number) => (i % 2 ? '' : `${i * 20}`), unit: 'km/h', red: 1, read: ({ speed }: Driven) => (speed * 3.6) / topSpeed },
    ]
    const panel = new Group()
    panel.position.set(eye.x, eye.y - below, eye.z - ahead)
    panel.rotation.x = -Math.atan2(below, ahead) // faces the eyes
    const needle = new BoxGeometry(0.0035, radius * 0.8, 0.002).translate(0, radius * 0.34, 0.004)
    const hub = new CylinderGeometry(0.007, 0.007, 0.006, 16).rotateX(Math.PI / 2).translate(0, 0, 0.004)
    const red = new MeshBasicMaterial({ color: 0xe03020 })
    for (const { side, read, ...face } of dials) {
      const material = new MeshBasicMaterial({ map: drawDial(face) })
      this.faces.push(material)
      const dial = new Mesh(new PlaneGeometry(2 * radius, 2 * radius), material)
      dial.position.x = (side * gap) / 2
      const hand = new Group()
      hand.add(new Mesh(needle, red), new Mesh(hub, red))
      hand.rotation.z = MathUtils.degToRad(cockpitSettings.dials.from)
      this.needles.push({ mesh: hand, read })
      dial.add(hand)
      panel.add(dial)
    }
    this.root.add(panel)
  }

  private addWipers(): void {
    const { side, wipers } = this.glass
    const material = new MeshLambertMaterial({ color: cockpitSettings.colors.wiper })
    const glass = new Group()
    glass.applyMatrix4(this.pane)
    for (const { x, y, z: reach } of wipers) {
      const arm = new Group()
      arm.position.set(x * side, y, 0.02) // outside
      arm.add(new Mesh(new BoxGeometry(reach * 0.62, 0.014, 0.008).translate(reach * 0.31, 0, 0.008), material))
      arm.add(new Mesh(new BoxGeometry(reach * 0.8, 0.009, 0.012).translate(reach * 0.6, 0, -0.004), material))
      this.wipers.push(arm)
      glass.add(arm)
    }
    this.root.add(glass)
  }
}

const ONE = new Vector3(1, 1, 1)
const UP = new Vector3(0, 1, 0)
const projected = new Matrix4()

/** Of one colour, ready to be merged with others. */
function painted(geometry: BufferGeometry, color: number): BufferGeometry {
  const whole = geometry.index ? geometry.toNonIndexed() : geometry
  whole.deleteAttribute('uv')
  const { r, g, b } = new Color(color)
  const { count } = whole.getAttribute('position')
  whole.setAttribute('color', new BufferAttribute(Float32Array.from({ length: 3 * count }, (_, i) => [r, g, b][i % 3]!), 3))
  return whole
}

function drawDial({ marks, label, unit, red }: { marks: number; label: (i: number) => string; unit: string; red: number }): CanvasTexture {
  const { from, sweep } = cockpitSettings.dials
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = PIXELS
  const pen = canvas.getContext('2d')!
  const middle = PIXELS / 2
  const angleAt = (share: number) => MathUtils.degToRad(-90 - from + sweep * share)
  pen.fillStyle = '#17191d' // around it, as the board
  pen.fillRect(0, 0, PIXELS, PIXELS)
  pen.fillStyle = '#050608'
  pen.strokeStyle = '#6a7078'
  pen.lineWidth = 4
  pen.beginPath()
  pen.arc(middle, middle, middle - 4, 0, 2 * Math.PI)
  pen.fill()
  pen.stroke()
  pen.strokeStyle = '#d02c20'
  pen.lineWidth = 9
  pen.beginPath()
  pen.arc(middle, middle, middle - 15, angleAt(red), angleAt(1))
  if (red < 1) pen.stroke()
  pen.strokeStyle = pen.fillStyle = '#f2f4f6'
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.font = '600 25px sans-serif'
  for (let i = 0; i <= 2 * marks; i++) {
    const angle = angleAt(i / 2 / marks)
    const [x, y] = [Math.cos(angle), Math.sin(angle)]
    pen.lineWidth = i % 2 ? 2 : 5
    pen.beginPath()
    pen.moveTo(middle + x * (middle - 11), middle + y * (middle - 11))
    pen.lineTo(middle + x * (middle - (i % 2 ? 19 : 27)), middle + y * (middle - (i % 2 ? 19 : 27)))
    pen.stroke()
    if (i % 2 === 0) pen.fillText(label(i / 2), middle + x * (middle - 46), middle + y * (middle - 46))
  }
  pen.font = '17px sans-serif'
  pen.fillText(unit, middle, middle + 82)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
