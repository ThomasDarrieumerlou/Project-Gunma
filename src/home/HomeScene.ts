import { Box3, CatmullRomCurve3, Color, MathUtils, Mesh, PCFShadowMap, PerspectiveCamera, PointLight, Scene, SpotLight, Timer, Vector2, Vector3, Vector4, WebGLRenderer, type Material, type Object3D, type Texture } from 'three'
import { Clock } from '../game/lighting/Clock'
import { Lighting } from '../game/lighting/Lighting'
import { lightingSettings } from '../game/lighting/settings'
import { CarModel } from '../game/scenery/carModel'
import { Cockpit } from '../game/scenery/cockpit'
import type { NearTrees } from '../game/scenery/plants/NearTrees'
import { treeState } from '../game/scenery/plants/treeMaterials'
import { groundWeather } from '../game/scenery/surfaces'
import { defaultVehicle } from '../game/vehicles'
import type { CarSetup } from '../game/vehicles/setup'
import type { Drawing } from '../game/view/drawing'
import type { Quality } from '../game/view/quality'
import { ScreenPass } from '../game/view/ScreenPass'
import { ScreenWeather } from '../game/view/ScreenWeather'
import { blendSeasons } from '../game/weather/seasons'
import { createBuilding, type Building } from './building'
import { createCabin, SATNAV, type Cabin } from './cabin'
import { CarDoor } from './CarDoor'
import type { HomeSounds } from './HomeSounds'
import { createLandscape, createTrees } from './landscape'
import { homeSettings } from './settings'
import { isRoom, parents, spotsOf, type HomeView, type SpotId } from './views'

const { car: places, garage, shop, times } = homeSettings

/** Where the camera is, what it looks at, how wide it sees. `aside`: share of the picture that a panel covers on the right. */
interface Shot {
  at: Vector3
  look: Vector3
  field: number
  aside: number
}
const shot = (at: [number, number, number], look: [number, number, number], field = 45, aside = 0): Shot => ({ at: new Vector3(...at), look: new Vector3(...look), field, aside })
const PANEL = 0.27

/** In pixels of the page. */
export interface Rect {
  left: number
  top: number
  width: number
  height: number
}
/** What the page has to lay over the picture, once the camera stands still. */
export interface HomeState {
  view: HomeView
  isMoving: boolean
  spots: { id: SpotId; rect: Rect }[]
  /** The satnav, when it can be read. */
  screen: Rect | null
}

/** A move on its way: called at each frame with the seconds gone, true once it is over. */
type Step = (delta: number) => boolean

const DARK = new Color(0x24272a)
const LIT = new Color(0xf4f6ff)
const smooth = (t: number) => t * t * (3 - 2 * t)

/** The petrol station one arrives at. Owns its own scene and loop, freed before a game starts. Knows nothing about Vue. */
export class HomeScene {
  private readonly renderer: WebGLRenderer
  private readonly screen: ScreenPass
  private readonly dry = new ScreenWeather()
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(45, 1, 0.05, homeSettings.distance)
  private readonly timer = new Timer()
  private readonly resizeObserver: ResizeObserver
  private readonly lighting: Lighting
  private readonly building: Building
  private readonly model = new CarModel(defaultVehicle)
  private readonly door: CarDoor
  private readonly cabin: Cabin
  private readonly cockpit = new Cockpit(defaultVehicle)
  private readonly trees: NearTrees
  private readonly canopyLight = new SpotLight(0xf3f1e2, 120, 22, 1.15, 0.7, 1.6)
  private readonly garageLight = new PointLight(0xeaf2ff, 0, 18, 0.5)
  /** What the forecourt sends back on the front of the building. */
  private readonly frontLight = new PointLight(0xf6e8cc, 34, 16, 1.3)
  private readonly shopLight = new PointLight(0xffe7bd, 26, 13, 1.5)
  private readonly cabinLight = new PointLight(0xffe2b8, 0, 2.6, 1.2)
  private readonly glow = new Color()

  private view: HomeView = 'station'
  private now: Shot
  private steps: { run: Step; done: () => void }[] = []
  private isMoving = false
  private pace = 1
  private doorAngle = 0
  private time = 0
  /** Since the player arrived, to look around the car. */
  private since = 0

  constructor(
    private readonly canvas: HTMLCanvasElement,
    { quality, drawing, setup }: { quality: Quality; drawing: Drawing; setup: CarSetup },
    private readonly sounds: HomeSounds,
    private readonly onChange: (state: HomeState) => void,
    /** Some people get sick when the picture moves: everything then happens at once. */
    private readonly isStill: boolean,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality.view.resolution.maxRatio))
    this.renderer.localClippingEnabled = true
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.screen = new ScreenPass(this.renderer, quality.smooth, drawing)
    this.clearWeather()

    const { hour, date, site } = homeSettings.light
    this.lighting = new Lighting(this.scene, site, { ...lightingSettings, time: { start: hour, speed: 0, date, daysPerNight: 1 } }, homeSettings.distance)
    this.building = createBuilding()
    this.trees = createTrees()
    this.scene.add(createLandscape(new Color(0x6b5560)), this.building.root, this.trees.root)
    this.building.root.traverse((object) => (object.receiveShadow = true))

    const { root, body, lamps } = this.model
    this.model.dress(setup)
    this.model.setNight(0)
    for (const { mesh, isFront } of lamps) if (isFront) mesh.material.emissiveIntensity = 0
    body.traverse((object) => (object.castShadow = true))
    this.door = new CarDoor(this.model, defaultVehicle)
    this.cabin = createCabin(defaultVehicle)
    this.cabinLight.position.copy(this.cabin.eyes).setX(0).add(new Vector3(0, 0.12, -0.12))
    this.cabin.root.traverse((object) => (object.receiveShadow = true))
    root.add(this.cabin.root, this.cabinLight)
    this.cockpit.root.visible = false
    this.scene.add(root, this.cockpit.root)

    const { canopyLight, garageLight, shopLight } = this
    canopyLight.position.set(0.6, homeSettings.canopy.height - 0.15, 4.6)
    canopyLight.target.position.set(0.6, 0, 4.5)
    canopyLight.castShadow = true
    canopyLight.shadow.mapSize.set(1024, 1024)
    canopyLight.shadow.radius = 5
    canopyLight.shadow.bias = -0.002
    garageLight.position.set((garage.left + garage.right) / 2, homeSettings.building.height - 0.5, -10.4)
    shopLight.position.set(shop.door.at, homeSettings.building.height - 1, -8.6)
    this.frontLight.position.set(-0.4, 3.2, -1.2)
    this.scene.add(canopyLight, canopyLight.target, garageLight, shopLight, this.frontLight)

    this.park('outside')
    this.now = this.shotOf('station')
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(canvas)
    this.resize()
    this.timer.connect(document)
    // Both looks of the car now, not in the middle of a move.
    this.cockpit.root.visible = true
    this.renderer.compile(this.scene, this.camera)
    this.cockpit.root.visible = false
    this.renderer.setAnimationLoop((time) => this.frame(time))
    this.tell()
  }

  /** Paint and finish, seen at once. */
  dress(setup: CarSetup): void {
    this.model.dress(setup)
    this.door.refresh()
  }

  /** Everything goes faster until the end of the move. */
  hurry(): void {
    this.pace = homeSettings.hurry
  }

  /** Walks to a place next to this one. Ignored in the middle of another move. */
  async go(to: HomeView): Promise<void> {
    if (this.isMoving || to === this.view) return
    const from = this.view
    this.isMoving = true
    this.pace = this.isStill ? 1e4 : 1
    this.view = to
    this.tell()
    const trip = `${from}>${to}`
    if (trip === 'station>gps') await this.getIn()
    else if (trip === 'gps>station') await this.getOut()
    else if (trip === 'station>garage') await this.enterGarage()
    else if (trip === 'garage>station') await this.leaveGarage()
    else if (trip === 'station>shop') await this.enterShop()
    else if (trip === 'shop>station') await this.leaveShop()
    else await this.move(this.shotOf(to), times.turn)
    this.isMoving = false
    this.since = 0
    this.tell()
  }

  back(): void {
    const parent = parents[this.view]
    if (parent) void this.go(parent)
  }

  /** The player has picked how to play: the engine starts, and one looks at the road. */
  async leave(): Promise<void> {
    if (this.isMoving) return
    this.isMoving = true
    this.pace = this.isStill ? 1e4 : 1
    this.tell()
    void this.sounds.ignite(defaultVehicle.sound.recordings.find(({ throttle }) => throttle === 'idle')!.file)
    await this.move(this.inCar(this.cabin.eyes, this.cabin.eyes.clone().add(new Vector3(-0.1, -0.12, -2)), 58), times.leave)
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null)
    this.resizeObserver.disconnect()
    this.timer.dispose()
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return
      object.geometry.dispose()
      for (const material of [object.material].flat() as (Material & { map?: Texture | null })[]) {
        material.map?.dispose()
        material.dispose()
      }
    })
    this.canopyLight.dispose()
    this.screen.dispose()
    this.renderer.dispose()
  }

  // ---- What happens on the way ----

  private async getIn(): Promise<void> {
    const outside = this.cabin.eyes.clone().add(new Vector3(1.75, 0.3, 1.05))
    await this.move(this.inCar(outside, this.cabin.eyes.clone().add(new Vector3(0, -0.25, -0.15)), 56), times.walk)
    this.sounds.openCar()
    await this.turn((t) => this.openDoor(t * homeSettings.doorAngle), times.carDoor)
    void this.turn((t) => (this.cabinLight.intensity = 0.45 * t), times.sit)
    // In through the opening, behind the pillar, then down on the seat.
    const seated = this.inCar(this.cabin.eyes, this.cabin.eyes.clone().add(new Vector3(0, -0.12, -2)), 58)
    await this.move(seated, times.sit, [this.at(this.cabin.eyes.clone().add(new Vector3(0.75, 0.04, 0.24)))], () => {
      if (this.camera.position.distanceTo(seated.at) < 0.32) this.sitDown(true)
    })
    this.sitDown(true)
    this.openDoor(0)
    this.sounds.shutCar()
    await this.move(this.shotOf('gps'), times.turn)
  }

  private async getOut(): Promise<void> {
    await this.move(this.inCar(this.cabin.eyes, this.cabin.eyes.clone().add(new Vector3(1.2, -0.1, -0.7)), 58), times.turn)
    this.sounds.openCar()
    this.openDoor(homeSettings.doorAngle)
    this.sitDown(false)
    const outside = this.cabin.eyes.clone().add(new Vector3(1.75, 0.3, 1.05))
    await this.move(this.inCar(outside, this.cabin.eyes.clone().add(new Vector3(0, -0.2, -0.2)), 52), times.sit * 0.7)
    void this.turn((t) => {
      this.openDoor((1 - t) * homeSettings.doorAngle)
      this.cabinLight.intensity = 0.45 * (1 - t)
    }, times.carDoor).then(() => this.sounds.shutCar())
    await this.move(this.shotOf('station'), times.walk)
  }

  private async enterGarage(): Promise<void> {
    const { door } = garage
    this.sounds.shutter(times.shutter)
    void this.turn((t) => this.raise(t), times.shutter)
    await this.move(shot([door.at, 1.65, 0.2], [door.at, 1.35, -9], 50), times.walk, [new Vector3(3.6, 1.7, 7.2)])
    // It is still dark inside: the car is brought in unseen.
    await this.move(shot([door.at + 0.4, 1.65, homeSettings.building.front - 0.5], [door.at - 0.6, 1.4, -12], 55), times.sit * 0.8)
    this.park('garage')
    this.sounds.tubes()
    await this.turn((t) => this.light(t < 0.12 || (t > 0.3 && t < 0.4) ? 0.6 : t > 0.7 ? 1 : 0), 0.7)
    this.light(1)
    await this.move(this.shotOf('garage'), times.turn)
  }

  private async leaveGarage(): Promise<void> {
    const { door } = garage
    this.sounds.pick()
    this.light(0)
    this.park('outside')
    await this.move(shot([door.at, 1.65, 0.6], [door.at, 1.35, -9], 50), times.sit * 0.8)
    this.sounds.shutter(times.shutter)
    void this.turn((t) => this.raise(1 - t), times.shutter)
    await this.move(this.shotOf('station'), times.walk, [new Vector3(3.6, 1.7, 7.2)])
  }

  private async enterShop(): Promise<void> {
    const { door } = shop
    await this.move(shot([door.at + 0.1, 1.65, -2.2], [door.at, 1.4, -9], 50), times.walk, [new Vector3(-2.6, 1.7, 7)])
    this.sounds.slide(times.slide)
    this.sounds.welcome()
    void this.turn((t) => this.slide(t), times.slide)
    await this.move(this.shotOf('shop'), times.walk)
  }

  private async leaveShop(): Promise<void> {
    await this.move(shot([shop.door.at + 0.1, 1.65, -2.2], [shop.door.at, 1.4, -9], 50), times.sit * 0.8)
    this.sounds.slide(times.slide)
    void this.turn((t) => this.slide(1 - t), times.slide)
    await this.move(this.shotOf('station'), times.walk, [new Vector3(-2.6, 1.7, 7)])
  }

  // ---- What moves ----

  private raise(share: number): void {
    this.building.shutter.scale.y = Math.max(0.02, 1 - share)
  }

  private slide(share: number): void {
    const { at, width } = shop.door
    this.building.panes.forEach((pane, i) => (pane.position.x = at + (i ? 1 : -1) * (width / 4 + 0.94 * share * (width / 2))))
  }

  private light(share: number): void {
    this.garageLight.intensity = 4.6 * share
    this.building.tubes.color.lerpColors(DARK, LIT, share)
  }

  private openDoor(angle: number): void {
    this.doorAngle = angle
    this.door.set(angle)
  }

  /** From inside, the driver sees the dashboard of the game. */
  private sitDown(isIn: boolean): void {
    this.cockpit.root.visible = isIn
    this.cabin.dummy.visible = !isIn
  }

  private park(place: keyof typeof places): void {
    const { x, z, heading } = places[place]
    const { root } = this.model
    root.position.set(x, 0, z)
    root.rotation.y = heading
    this.openDoor(this.doorAngle)
    this.renderer.shadowMap.needsUpdate = true
  }

  // ---- Where to look from ----

  /** From the car to the world. */
  private at(spot: Vector3): Vector3 {
    this.model.root.updateMatrixWorld()
    return this.model.root.localToWorld(spot.clone())
  }

  private inCar(at: Vector3, look: Vector3, field: number): Shot {
    return { at: this.at(at), look: this.at(look), field, aside: 0 }
  }

  private shotOf(view: HomeView): Shot {
    const { satnav, seat, eyes } = this.cabin
    if (view === 'gps') return this.inCar(satnav.at.clone().addScaledVector(satnav.facing, 0.235), satnav.at, 50)
    if (view === 'seat') return this.inCar(new Vector3(-0.06, eyes.y - 0.03, eyes.z + 0.13), seat.clone().add(new Vector3(0.03, 0, 0.01)), 48)
    if (view === 'shop') return shot([shop.door.at + 0.2, 1.6, -6.9], [shop.door.at - 0.5, 1.15, -12], 58)
    if (view === 'garage') return shot([6.3, 1.72, homeSettings.building.front - 0.45], [5.4, 1.5, -13], 62)
    if (view === 'paint' || view === 'tune') return this.aroundCar(0)
    if (isRoom(view)) {
      const thing = this.building.rooms[view]
      const middle = new Box3().setFromObject(thing).getCenter(new Vector3())
      const back = view === 'world' || view === 'controls' ? new Vector3(0.1, 0, 2.1) : new Vector3(-1.5, 0.35, 0.85)
      return { at: middle.clone().add(back), look: middle, field: 48, aside: PANEL }
    }
    // Wide enough for both doors, on any screen.
    const field = MathUtils.clamp(2 * MathUtils.radToDeg(Math.atan(0.62 / (this.camera.aspect || 1.6))), 36, 62)
    return shot([-0.3, 1.75, 14.6], [0.35, 1.62, -2], field)
  }

  /** Slowly from one side of the car to the other. */
  private aroundCar(time: number): Shot {
    const { x, z } = places.garage
    const angle = 0.42 + 0.5 * Math.sin((2 * Math.PI * time) / 30)
    return { at: new Vector3(x + 4.4 * Math.sin(angle), 1.5, z + 4.4 * Math.cos(angle)), look: new Vector3(x, 0.65, z), field: 50, aside: PANEL }
  }

  /** Goes to a shot, by way of some spots. */
  private move(to: Shot, seconds: number, by: Vector3[] = [], each?: () => void): Promise<void> {
    const from = this.now
    const path = new CatmullRomCurve3([from.at, ...by, to.at], false, 'centripetal')
    return this.turn((t) => {
      const mix = (key: 'field' | 'aside') => MathUtils.lerp(from[key], to[key], t)
      this.now = { at: t < 1 ? path.getPoint(t) : to.at, look: from.look.clone().lerp(to.look, t), field: mix('field'), aside: mix('aside') }
      this.aim()
      each?.()
    }, seconds)
  }

  /** Calls `each` with 0 to 1, slow at both ends. */
  private turn(each: (share: number) => void, seconds: number): Promise<void> {
    let gone = 0
    return new Promise((done) => {
      this.steps.push({
        run: (delta) => {
          gone += delta * this.pace
          each(smooth(Math.min(1, gone / seconds)))
          return gone >= seconds
        },
        done,
      })
    })
  }

  private aim(): void {
    const { camera, now, canvas } = this
    camera.fov = now.field
    camera.position.copy(now.at)
    camera.lookAt(now.look)
    const { clientWidth: width, clientHeight: height } = canvas
    if (now.aside > 0) camera.setViewOffset(width, height, (now.aside * width) / 2, 0, width, height)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas
    if (!width || !height) return
    this.camera.aspect = width / height
    this.renderer.setSize(width, height, false)
    if (!this.isMoving) this.now = this.shotOf(this.view)
    this.aim()
    this.tell()
  }

  private frame(time: number): void {
    this.timer.update(time)
    const delta = Math.min(0.1, this.timer.getDelta())
    this.time += delta
    this.since += delta
    // A copy: what is over may ask for more.
    for (const step of [...this.steps]) {
      if (!step.run(delta)) continue
      this.steps.splice(this.steps.indexOf(step), 1)
      step.done()
    }
    if (!this.isMoving && (this.view === 'paint' || this.view === 'tune')) {
      this.now = this.aroundCar(this.since)
      this.aim()
    }
    const { sway } = groundWeather
    const wind = homeSettings.wind * (0.8 + 0.2 * Math.sin(this.time * 0.4))
    sway.value.set(wind, 0.3 * wind, this.time % 1000)
    this.trees.update(this.camera)
    this.lighting.update(delta, this.camera.position)
    const { position, quaternion: rotation } = this.model.root
    if (this.cockpit.root.visible) this.cockpit.update({ position, rotation, rpm: 0, speed: 0 }, 0, this.dry, this.lighting.night, delta)
    this.renderer.render(this.scene, this.camera)
    this.screen.draw({ rush: 0, horizon: 0.5, isBehindCar: false, glass: null, glow: this.glow, forces: { push: 0, side: 0 }, delta }, this.dry, true)
  }

  /** The last game may have left snow on everything. */
  private clearWeather(): void {
    const { mildGround, coldGround, rainfall, bloom, leaves, litterTint, fieldTint, paddyTint, fallen } = groundWeather
    mildGround.value = new Vector4()
    coldGround.value = new Vector4()
    rainfall.value = new Vector2()
    const { day } = new Clock(0, 0, homeSettings.light.date, 1)
    blendSeasons(day, { grass: bloom.value, leaves: leaves.value, litter: litterTint.value, field: fieldTint.value, paddy: paddyTint.value })
    fallen.value = treeState.bare.value = 0
  }

  private tell(): void {
    const { view, isMoving } = this
    const spots = isMoving ? [] : (spotsOf[view] ?? []).map((id) => ({ id, rect: this.rectOf(this.objectOf(id)) }))
    this.onChange({ view, isMoving, spots, screen: !isMoving && view === 'gps' ? this.screenRect() : null })
  }

  private objectOf(id: SpotId): Object3D {
    const { building, cabin, model } = this
    if (id === 'car') return model.body
    if (id === 'garage') return building.shutter
    if (id === 'shop') return building.panes[0]
    if (id === 'race') return cabin.stopwatch
    if (id === 'free') return cabin.map
    return building.rooms[id]
  }

  /** Around a thing, as seen on the page. */
  private rectOf(object: Object3D): Rect {
    const box = new Box3().setFromObject(object)
    if (object === this.building.panes[0]) box.expandByObject(this.building.panes[1])
    const { min, max } = box
    return this.around([min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z)))))
  }

  private screenRect(): Rect {
    const { at, facing } = this.cabin.satnav
    const across = new Vector3(0, 1, 0).cross(facing).normalize()
    const up = facing.clone().cross(across)
    return this.around([-1, 1].flatMap((x) => [-1, 1].map((y) => this.at(at.clone().addScaledVector(across, (x * SATNAV.width) / 2).addScaledVector(up, (y * SATNAV.height) / 2)))))
  }

  private around(corners: Vector3[]): Rect {
    const { clientWidth: width, clientHeight: height } = this.canvas
    const spots = corners.map((corner) => corner.project(this.camera))
    const [xs, ys] = [spots.map(({ x }) => ((x + 1) / 2) * width), spots.map(({ y }) => ((1 - y) / 2) * height)]
    const [left, top] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys))]
    return { left, top, width: Math.min(width, Math.max(...xs)) - left, height: Math.min(height, Math.max(...ys)) - top }
  }
}
