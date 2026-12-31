import {
  Color,
  LineSegments,
  Material,
  MathUtils,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Points,
  Scene,
  type Texture,
  Timer,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'
import { CarAudio } from './audio/CarAudio'
import { Backfire } from './backfire'
import { Car, type Controls } from './car'
import { CarDamage } from './damage/CarDamage'
import { feel, mergeControls, type GamepadLink } from './controls'
import { Keyboard } from './keyboard'
import { Mouse } from './mouse'
import { Lighting } from './lighting/Lighting'
import { lightingSettings } from './lighting/settings'
import type { MapAssets } from './maps'
import { RoadNetwork } from './network'
import { Pavement } from './pavement'
import type { Jolt } from './physics/jolt'
import { World } from './physics/World'
import type { StrainReading } from './strain'
import { Race, type GameMode, type RacePhase } from './race'
import type { Place } from './track'
import { CarModel } from './scenery/carModel'
import type { Company } from './others/Company'
import { Contest, type ContestReading } from './others/Contest'
import { Convoy, MOST, type Message, type OtherReading } from './others/Convoy'
import { wordIds, type WordId } from './others/notes'
import { Ghost, type GhostReading } from './others/Ghost'
import type { Recording } from './others/Recording'
import { Cockpit } from './scenery/cockpit'
import { createDelineators } from './scenery/delineators'
import { createGuides } from './scenery/guides'
import { createLamps, StreetLights } from './scenery/lamps'
import { Clutter } from './clutter/Clutter'
import { placeStorm, placeWorks } from './clutter/placing'
import { createWorks } from './scenery/works'
import { createMirrors, placeMirrors } from './scenery/mirrors'
import { Mirrors } from './view/Mirrors'
import { createStations, lightsOf } from './scenery/stations'
import { bayOf, findStations, stationAt, type Station } from './stations'
import { soil } from './grime'
import { tyreKinds, type CarSetup } from './vehicles/setup'
import { stockTuning, tune } from './vehicles/tuning'
import { GarageCamera } from './view/GarageCamera'
import { createSigns } from './scenery/signs'
import { createPylons } from './scenery/sights'
import { Forest } from './scenery/forest'
import { Region } from './scenery/Region'
import { Grass } from './scenery/plants/Grass'
import { Meadow } from './scenery/plants/meadow'
import { NearTrees } from './scenery/plants/NearTrees'
import type { PlantLevel } from './scenery/plants/plantSettings'
import { photographTrees, treeState } from './scenery/plants/treeMaterials'
import { planDetails, planSolids } from './scenery/solids'
import { Terrain } from './scenery/terrain'
import { groundWeather, type GroundSurface } from './scenery/surfaces'
import { defaultVehicle } from './vehicles'
import { cameraSettings, viewIds, type ViewId } from './view/cameraSettings'
import { CarCamera } from './view/CarCamera'
import { Dust } from './view/Dust'
import { LightTrails } from './view/LightTrails'
import { Bolt } from './view/Bolt'
import { Meter, type MeterReading } from './view/Meter'
import { leafFallSettings, Rain, snowfallSettings } from './view/Rain'
import type { Drawing } from './view/drawing'
import type { Quality } from './view/quality'
import { Sparks } from './view/Sparks'
import { SnowTracks } from './view/SnowTracks'
import { ScreenPass } from './view/ScreenPass'
import { ScreenWeather } from './view/ScreenWeather'
import { Resolution } from './view/Resolution'
import { View, type Area } from './view/View'
import type { WeatherChoice } from './weather/settings'
import { seaLevelTemperature } from './weather/climate'
import { shedAt } from './weather/litter'
import { barenessOn, blendSeasons, seasonOf } from './weather/seasons'
import { Weather } from './weather/Weather'
import { exposureAt, windAtHeight } from './weather/wind'

const STEP = 1 / 120
const MAX_FRAME = 0.1 // after a stall, slow down rather than simulate a long jump
const STILL = 1 // m/s: slow enough to walk into a garage
const PARKED: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: true }
const BRAKING: Controls = { throttle: 0, brake: 0.6, steer: 0, handbrake: false }
const SLOT = 9 // metres between two players at the start
const WORLD_EVERY = 2000 // milliseconds between two news of the weather
const OUTSIDE = 0x111a2b // around the map, seen from the sky
const NOON = 12 // the map is always drawn in full light
const SKY_HEIGHT = 4000
/** Milliseconds per picture for the scenery to come: on the road, while the picture waits, and for the map screen. */
const [ROAD_BUDGET, WAIT_BUDGET, SKY_BUDGET] = [3, 40, 30]

const WHITE = new Color(1, 1, 1)
const GLOW = 0.28 // of snow on the glass, for the light of the sky
const LEAVES = 160 // in the air around the camera, at most
const STORM = 9 // m/s: the wind that bends the trees as in `windSettings.trees`

/** What the interface needs to know, sent once per frame. */
export interface RaceSnapshot {
  phase: RacePhase
  time: number
  speedKmh: number
  /** 1 and up, 0 in neutral, -1 in reverse. */
  gear: number
  rpm: number
  progress: number
  /** Metres driven since the start. */
  driven: number
  roadName: string
  drifting: boolean
  x: number
  z: number
  /** Radians. 0 is north, positive turns left. */
  heading: number
  /** Time of day, 0 to 24. */
  hour: number
  /** Midnight of the day, in milliseconds of universal time. */
  date: number
  /** Darkness of the edges of the view at very high speed, 0 to 1. */
  shade: number
  weather: string
  /** Metres above the sea. */
  height: number
  /** °C. */
  temperature: number
  wind: { speedKmh: number; /** Degrees, 0 is north and 90 east. */ from: number }
  view: ViewId
  /** Tyres and brakes. Null when they change nothing. */
  strain: StrainReading | null
  /** Name of the petrol station where the car stands still. */
  station: string | null
  /** While the car is worked on. */
  garage: GarageReading | null
  /** The best run, against the clock, once there is one. */
  ghost: GhostReading | null
  /** The other players on the road. */
  others: OtherReading[]
  /** What the players said lately. */
  said: Message[]
  /** Of a race between players. */
  contest: ContestReading | null
  /** What a frame costs, while the player wants to know. */
  meter: MeterReading | null
}

/** What a garage could do for the car. Shares from 0 to 1. */
export interface GarageReading {
  isDamaged: boolean
  grime: number
  tyreWear: number
  brakeWear: number
}
export type Service = 'body' | 'wash' | 'tyres' | 'brakes'

export interface GameOptions {
  mode: GameMode
  /** Of a stage of the map. */
  stage: string
  weather: WeatherChoice
  /** First day, year-month-day. */
  date: string
  /** At the start, 0 to 24. The usual one without it. */
  hour?: number
  quality: Quality
  /** Grass and trees. */
  plants: PlantLevel
  drawing: Drawing
  /** Where the player looks from first. */
  view: ViewId
  /** How much heat and wear change the car: see `strainLevels`. */
  strainImpact: number
  /** Of the garage. */
  setup: CarSetup
  /** To race against. Null without one yet. */
  ghost: Recording | null
  /** A run faster than the ghost, to keep. */
  onBest: (run: Recording) => void
  /** To drive with. Null when alone. */
  company: Company | null
  /** To drive with as well as the keyboard. */
  pad: GamepadLink
}

/** East and south of a wheel. */
function groundUnder(car: Car, wheel: Vector3): [x: number, z: number] {
  const { x, z } = spot.copy(wheel).applyQuaternion(car.rotation).add(car.position)
  return [x, z]
}
const spot = new Vector3()
const ahead = new Vector3()

/** Owns the Three.js scene and the loop. Knows nothing about Vue. */
export class Game {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera: PerspectiveCamera
  private readonly eye: CarCamera
  private readonly screen: ScreenPass
  private readonly screenWeather = new ScreenWeather()
  private readonly cockpit: Cockpit
  /** Light that snow and frost on the glass take from the sky. */
  private readonly glow = new Color()
  private readonly trails: LightTrails
  private readonly dust = new Dust()
  private readonly sparks = new Sparks()
  private readonly backfire: Backfire
  private readonly tracks = new SnowTracks()
  private readonly timer = new Timer()
  private readonly resizeObserver: ResizeObserver
  private readonly keyboard: Keyboard
  private readonly mouse: Mouse
  private readonly race: Race
  private readonly world: World
  private readonly model: CarModel
  private readonly damage: CarDamage
  /** Only against the clock. */
  private readonly ghost: Ghost | null
  private readonly company: Company | null
  private readonly convoy: Convoy | null
  /** Only for a race between players. */
  private readonly contest: Contest | null
  /** Seconds left at the last beep. */
  private beeped = 0
  /** When the weather was last told, or taken, on the clock of the room. */
  private worldAt = -Infinity
  private toldWeather = ''
  /** Of the last picture, in milliseconds. */
  private drawnAt: number | null = null
  /** The player reads the menu while the world goes on. */
  private isInMenu = false
  private readonly audio: CarAudio
  private readonly lighting: Lighting
  private readonly streetLights: StreetLights
  private readonly clutter: Clutter
  private readonly mirrors: Mirrors
  private readonly view: View
  private readonly region: Region
  /** The car was put somewhere else: the picture waits for the scenery. */
  private isArriving = true
  private readonly resolution: Resolution
  private readonly weather: Weather
  private readonly rain: Rain
  private readonly snow: Rain
  private readonly leafFall = new Rain(LEAVES, leafFallSettings, groundWeather.litterTint.value)
  private readonly bolt: Bolt
  private readonly meter: Meter
  private readonly maxRatio: number
  private pending = 0
  private readonly mode: GameMode
  private readonly pad: GamepadLink
  private readonly latitude: number
  private readonly ground: GroundSurface
  private readonly nearTrees: NearTrees
  private readonly grass: Grass
  private readonly treePictures: WebGLRenderTarget
  private readonly stations: Station[]
  private readonly garageCamera = new GarageCamera()
  /** While the car is worked on. `view`: where the player looked from. */
  private garage: { towardsRoad: Vector3; view: ViewId } | null = null
  private grime = 0
  /** The settings of the car, to change them only when they do. */
  private tuning = JSON.stringify(stockTuning())

  constructor(
    jolt: Jolt,
    canvas: HTMLCanvasElement,
    { data, ground, vegetation, canopy }: MapAssets,
    { mode, stage: stageId, weather, date, hour, quality, plants, drawing, view: from, strainImpact, setup, ghost, onBest, company, pad }: GameOptions,
    private readonly onFrame: (snapshot: RaceSnapshot) => void,
    private readonly vehicle = defaultVehicle,
  ) {
    const { view } = quality
    this.mode = mode
    this.pad = pad
    this.company = company
    this.latitude = data.projection.lat
    this.maxRatio = view.resolution.maxRatio
    this.resolution = new Resolution(view.resolution)
    this.camera = new PerspectiveCamera(60, 1, 0.3, view.distance)
    this.weather = new Weather(weather, undefined, undefined, mode === 'free' ? seasonOf(new Date(date)) : undefined)
    this.rain = new Rain(quality.drops)
    this.snow = new Rain(quality.drops, snowfallSettings)
    this.bolt = new Bolt(view.distance)
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(this.pixelRatio)
    this.renderer.setClearColor(OUTSIDE)
    this.screen = new ScreenPass(this.renderer, quality.smooth, drawing)
    this.meter = new Meter(this.renderer)

    const pavement = new Pavement(data.pavement)
    const network = new RoadNetwork(data.roads, pavement)
    const terrain = new Terrain(data.terrain, ground, vegetation, canopy)
    this.ground = terrain.surface
    this.eye = new CarCamera(this.camera, (x, z, onSlope) => pavement.groundAt(x, z)?.height ?? Math.max(onSlope, terrain.heightAt(x, z)))
    this.stations = findStations(data.parkings, pavement)
    const forest = new Forest(network.tracks, terrain, data)
    const { plans, lakes } = planDetails(network.tracks, terrain, data, pavement)
    const stations = createStations(this.stations)
    this.nearTrees = new NearTrees(plants.trees)
    this.treePictures = photographTrees(this.renderer)
    this.grass = new Grass(new Meadow(network.tracks, terrain, pavement, data), plants)
    this.world = new World(jolt, { terrain, tracks: network.tracks, rails: data.pavement.rails, guides: data.guides, objects: [stations], isGradual: true })
    const stage = data.stages.find(({ id }) => id === stageId) ?? data.stages[0]!
    // Against the clock, only its road counts.
    const open = mode === 'free' ? network : new RoadNetwork([{ ...data.roads[stage.road]!, links: [] }], pavement)
    this.race = new Race(open, mode === 'free' ? network.tracks[stage.road]! : open.main, stage, mode, new Car(this.world, open, vehicle), mode === 'free' && company ? company.slot * SLOT : 0, !!company)
    this.race.car.weather = this.weather
    this.race.car.strain.impact = strainImpact
    this.model = new CarModel(vehicle)
    this.backfire = new Backfire(vehicle.exhaust.backfire)
    this.cockpit = new Cockpit(vehicle)
    this.trails = new LightTrails(this.model.lamps)
    this.model.root.add(this.trails.root)
    this.damage = new CarDamage(this.world, this.race.car, this.model)
    this.audio = new CarAudio(this.race.car, company ? MOST : 0)
    this.ghost = mode === 'race' && !company ? new Ghost(vehicle, STEP, ghost, onBest) : null
    if (this.ghost) this.scene.add(this.ghost.car.root)
    this.convoy = company && new Convoy(vehicle, company, this.damage.wreck)
    if (this.convoy) this.scene.add(this.convoy.root)
    this.contest = company && mode === 'race'
      ? new Contest(company, this.race, (ahead, isNew) => {
          if (isNew) this.renew(true)
          this.race.lineUp(ahead, isNew)
          this.arrive()
        })
      : null
    const { rails, poles } = this.world
    const [mirrors, signs, guides, lamps, delineators] = [createMirrors(network.tracks), createSigns(network.tracks), createGuides(network.tracks, data.guides), createLamps(network.tracks), createDelineators(network.tracks)]
    poles.dress('sign', signs.parts)
    poles.dress('guide', guides.parts)
    poles.dress('lamp', lamps.parts)
    poles.dress('delineator', delineators.parts)
    poles.dress('mirror', mirrors.parts)
    this.mirrors = new Mirrors(placeMirrors(network.tracks), (i) => poles.leanOf('mirror', i) === 0, quality.mirrors)
    // Against the clock, the road stays free: only a storm puts something on it.
    const { works, things } = mode === 'free' ? placeWorks(network.tracks) : { works: [], things: [] }
    this.clutter = new Clutter([...things, ...placeStorm(open.tracks, (x, z) => terrain.woodsAt(x, z))])
    this.streetLights = new StreetLights(network.tracks, poles, quality.streetLights, lightsOf(this.stations))

    const { sights } = data
    const fixed = [
      stations, ...lakes, createPylons(sights, terrain), createWorks(works),
      guides.root, signs.root, lamps.root, delineators.root, mirrors.root, this.clutter.root,
    ]
    this.scene.add(...fixed)
    this.view = new View(terrain, network.tracks, fixed, view)
    this.region = new Region({ terrain, forest, plans: [...planSolids(network.tracks, terrain, data), ...plans], world: this.world, distance: view.distance, view: this.view, nearTrees: this.nearTrees })
    this.scene.add(
      this.view.terrain.root,
      this.region.root,
      rails.fixed,
      this.nearTrees.root,
      this.grass.root,
      poles.root,
      this.mirrors.glass,
      this.streetLights.root,
      rails.debris.mesh,
      this.damage.loose.root,
      this.model.root,
      this.tracks.mesh,
      this.dust.points,
      this.sparks.mesh,
      this.rain.mesh,
      this.snow.mesh,
      this.leafFall.mesh,
      this.bolt.mesh,
    )
    this.scene.matrixAutoUpdate = false // it never moves: or each picture would place again everything it holds

    this.lighting = new Lighting(this.scene, data.projection, { ...lightingSettings, time: { ...lightingSettings.time, date, start: hour ?? lightingSettings.time.start } }, view.distance)
    this.lighting.add(this.streetLights, this.model, this.trails, this.dust)

    const samples = this.region.createSamples()
    this.scene.add(samples)
    // Every set of shaders now, not in the middle of a bend: by day, at night, and close to street lamps.
    for (const [night, isLit] of [[0, false], [1, false], [1, true]] as const) {
      this.model.setNight(night)
      this.streetLights.setLit(isLit)
      this.renderer.compile(this.scene, this.camera)
    }
    samples.removeFromParent()

    this.cockpit.compile(this.renderer, this.camera)
    // Three.js waits for a set of shaders when it first draws with it: seconds, in the middle of a drive. Now, they are part of the loading.
    for (const program of this.renderer.info.programs ?? []) program.getUniforms()
    this.look(from)
    this.fit(setup)

    this.mouse = new Mouse(canvas)
    this.keyboard = new Keyboard({
      KeyC: () => this.look(viewIds[(viewIds.indexOf(this.eye.view) + 1) % viewIds.length]!),
      // Together, the hour and the weather are those of the one who leads.
      KeyH: () => this.leads && this.changeWorld(() => this.lighting.clock.skip(1)),
      KeyF: () => this.meter.toggle(),
      // Against the clock, the weather is the same from start to finish.
      ...(mode === 'free' && {
        KeyP: () => this.leads && this.changeWorld(() => this.weather.skip()),
        KeyJ: () => this.leads && this.changeWorld(() => this.lighting.clock.skipMonth()),
      }),
      KeyR: () => this.recover(),
      KeyX: () => this.repair(),
      // A race between players starts again for all, from the page.
      Enter: () => !this.contest && this.restart(),
      ...Object.fromEntries(wordIds.map((word, i) => [`Digit${i + 1}`, () => this.say(word)])),
    })
    this.resizeObserver = new ResizeObserver(() => this.resize(canvas))
    this.resizeObserver.observe(canvas)
    this.resize(canvas)
    this.restart(true)
    this.followWorld(true)
    this.timer.connect(document)
    this.setPaused(false)
  }

  /** On a free ride, the car stays as it is where a petrol station can work on it. */
  restart(isNew = this.mode === 'race' || !this.stations.length): void {
    this.renew(isNew)
    this.race.restart(isNew)
    this.ghost?.restart()
    this.arrive()
  }

  /** The road as it was, and the car too for a new game. */
  private renew(isNew: boolean): void {
    this.world.rails.repair()
    this.world.poles.repair()
    this.clutter.repair()
    if (isNew) for (const service of ['body', 'wash'] as const) this.serve(service)
  }

  /** Of a race between players. */
  giveUp(): void {
    this.race.giveUp()
  }

  /** To the other players. */
  say(word: WordId): void {
    this.convoy?.say(word)
  }

  /** On a free ride, right behind another player. */
  joinOther(id: string): void {
    const other = this.readOthers().find((reading) => reading.id === id)
    if (!other) return
    this.race.joinBehind(other)
    this.arrive()
  }

  /** Back on the road, where it left it. */
  recover(): void {
    this.race.recover()
    this.arrive()
  }

  /** At once, wherever the car is. Against the clock, the tyres and the brakes stay worn: they change the time. */
  repair(): void {
    this.serve('body')
    if (this.mode === 'race') return
    this.serve('tyres')
    this.serve('brakes')
  }

  /** Paint, tyres and settings. Other tyres are new ones. */
  fit(setup: CarSetup): void {
    const { car } = this.race
    const tyres = tyreKinds[setup.tyres]
    this.model.dress(setup)
    if (this.tuning !== JSON.stringify(setup.tuning)) {
      this.tuning = JSON.stringify(setup.tuning)
      car.adjust(tune(this.vehicle, setup.tuning))
    }
    if (car.tyres === tyres) return
    car.tyres = tyres
    car.strain.tyreRate = tyres.wear
    car.strain.renewTyres()
  }

  serve(service: Service): void {
    if (service === 'body') this.damage.repair()
    if (service === 'wash') this.grime = 0
    if (service === 'tyres') this.race.car.strain.renewTyres()
    if (service === 'brakes') this.race.car.strain.renewBrakes()
  }

  /** The station where the car stands still, if any. */
  private get stop(): Station | null {
    const { car } = this.race
    return this.mode === 'free' && this.stations.length && car.speed < STILL ? stationAt(this.stations, car.position) : null
  }

  /** Works on the car, if it stands in a station. The keyboard goes to the page. */
  enterGarage(): boolean {
    const { stop, race: { car } } = this
    if (!stop || this.garage) return false
    const { at, heading, towardsRoad } = bayOf(stop, car.heading)
    this.garage = { towardsRoad, view: this.eye.view }
    car.parkAt(at, heading)
    this.look('chase')
    this.garageCamera.start()
    this.keyboard.setEnabled(false)
    return true
  }

  leaveGarage(): void {
    if (!this.garage) return
    this.look(this.garage.view)
    this.garage = null
    this.keyboard.setEnabled(true)
  }

  /** Stops time, and leaves the keyboard to the page. */
  setPaused(paused: boolean): void {
    this.convoy?.setBusy(paused)
    this.keyboard.setEnabled(!paused && !this.garage)
    this.audio.setPaused(paused)
    this.renderer.setAnimationLoop(paused ? null : (time) => this.frame(time))
  }

  /** The keyboard goes to the page, the car brakes, and the world goes on: with others, nobody can stop it. */
  setMenu(isOpen: boolean): void {
    this.isInMenu = isOpen
    this.keyboard.setEnabled(!isOpen && !this.garage)
    this.convoy?.setBusy(isOpen)
  }

  /** The other players, even while the game is paused. */
  readOthers(): OtherReading[] {
    return this.convoy?.read() ?? []
  }

  private get leads(): boolean {
    return !this.company || this.company.isLead
  }

  /** The others hear of it at once. */
  private changeWorld(change: () => void): void {
    change()
    this.worldAt = -Infinity
  }

  /** Tells the weather and the hour when this player leads, takes them otherwise. */
  private followWorld(isFirst = false): void {
    const { company, weather, lighting: { clock } } = this
    if (!company) return
    const [now, { world }] = [company.now(), company]
    if (company.isLead && !(isFirst && world)) {
      if (now - this.worldAt < WORLD_EVERY && this.toldWeather === weather.id) return
      this.worldAt = now
      this.toldWeather = weather.id
      company.tellWorld({ weather: weather.id, isPicked: weather.isPicked, hour: clock.hour, date: clock.date.getTime(), at: now })
      return
    }
    if (!world || world.at === this.worldAt) return
    weather.obey(world.weather, world.isPicked, this.worldAt === -Infinity)
    clock.set(world.hour, world.date)
    clock.update(Math.max(0, now - world.at) / 1000)
    this.worldAt = isFirst && company.isLead ? -Infinity : world.at
  }

  showGhost(isShown: boolean): void {
    if (this.ghost) this.ghost.isEnabled = isShown
  }

  /** Of the car, 0 to 1. */
  setVolume(volume: number): void {
    this.audio.setVolume(volume)
  }

  private look(view: ViewId): void {
    this.eye.view = view
    this.eye.reset()
    const clear = view === 'chase' ? cameraSettings.onboard.hood.clear : cameraSettings.onboard[view].clear
    for (const fall of [this.rain, this.snow, this.leafFall]) fall.setClear(clear)
  }

  teleport(place: Place): void {
    this.race.teleport(place)
    this.arrive()
  }

  /** Once the car was put somewhere. */
  private arrive(): void {
    this.isArriving = true
    this.eye.reset()
  }

  /**
   * Draws a square part of the map as seen from the sky. Only while the game is paused: it borrows its canvas.
   * `size` is in pixels. False when the place is not built yet: to ask again a little later.
   */
  drawFromSky(target: CanvasRenderingContext2D, area: Area, size: number): boolean {
    const { left, right, top, bottom } = area
    if ((right - left) / size <= this.view.bareFrom && !this.region.show(area, SKY_BUDGET)) return false
    const { renderer, scene, model } = this
    const camera = new OrthographicCamera((left - right) / 2, (right - left) / 2, (bottom - top) / 2, (top - bottom) / 2, 1, 2 * SKY_HEIGHT)
    camera.up.set(0, 0, -1) // north at the top
    camera.position.set((left + right) / 2, SKY_HEIGHT, (top + bottom) / 2)
    camera.lookAt(camera.position.x, 0, camera.position.z)

    // In a corner of the canvas, as it is: giving it another size takes longer than the picture.
    const canvas = renderer.domElement
    const side = Math.min(size, canvas.width, canvas.height)
    const ratio = renderer.getPixelRatio()
    const { width, height } = renderer.getSize(new Vector2())
    const levels = [groundWeather.mildGround, groundWeather.coldGround].map((level) => ({ level, value: level.value }))
    const hidden = [model.root, ...(this.ghost ? [this.ghost.car.root] : []), ...(this.convoy ? [this.convoy.root] : []), this.rain.mesh, this.snow.mesh, this.leafFall.mesh, this.bolt.mesh, this.dust.points, this.sparks.mesh, this.tracks.mesh].filter(({ visible }) => visible)
    for (const object of hidden) object.visible = false
    this.streetLights.setLit(false) // it is noon, with the shaders of the day. The next `update` lights them again.
    for (const { level } of levels) level.value = new Vector4()
    renderer.setViewport(0, 0, side / ratio, side / ratio)
    const draw = () => this.nearTrees.hideFor(() => this.lighting.drawAt(NOON, () => renderer.render(scene, camera)))
    this.view.drawArea({ left, right, top, bottom }, (right - left) / size, draw)
    target.drawImage(canvas, 0, canvas.height - side, side, side, 0, 0, size, size)

    for (const object of hidden) object.visible = true
    for (const { level, value } of levels) level.value = value
    renderer.setViewport(0, 0, width, height)
    return true
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null)
    this.resizeObserver.disconnect()
    this.keyboard.dispose()
    this.convoy?.dispose()
    this.mouse.dispose()
    this.audio.dispose()
    this.world.dispose()
    this.timer.dispose()
    this.view.dispose()
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh || object instanceof Points || object instanceof LineSegments)) return
      object.geometry.dispose()
      for (const material of [object.material].flat() as (Material & { map?: Texture | null; emissiveMap?: Texture | null })[]) {
        material.map?.dispose()
        material.emissiveMap?.dispose()
        material.dispose()
      }
    })
    this.screen.dispose()
    this.cockpit.dispose()
    this.mirrors.dispose()
    this.treePictures.dispose()
    this.renderer.dispose()
  }

  private get pixelRatio(): number {
    return Math.min(window.devicePixelRatio, this.maxRatio) * this.resolution.share
  }

  private resize(canvas: HTMLCanvasElement): void {
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
  }

  private turnView(delta: number): void {
    const [drag, push] = [this.mouse.read(), this.pad.readLook()]
    if (this.garage) return
    const { mouse, stick } = cameraSettings.look
    this.eye.swing(drag.x * mouse + push.x * stick * delta, drag.y * mouse + push.y * stick * delta)
  }

  /** Three short beeps, and a long one at the start. */
  private countDown(contest: ContestReading | null): void {
    const left = Math.ceil(contest?.countdown ?? Infinity)
    if (left === this.beeped) return
    const wasClose = this.beeped <= 3
    this.beeped = left
    if (left > 0 && left <= 3) this.audio.beep(440, 0.15)
    else if (left === 0 && wasClose) this.audio.beep(880, 0.6)
  }

  private frame(time: number): void {
    this.timer.update(time)
    if (this.resolution.update(this.timer.getDelta(), this.meter.graphics)) this.renderer.setPixelRatio(this.pixelRatio)
    const delta = Math.min(this.timer.getDelta(), MAX_FRAME)
    const controls = this.garage ? PARKED : this.isInMenu ? (this.race.car.speed > STILL ? BRAKING : PARKED) : mergeControls(this.keyboard.read(), this.pad.read())
    const { meter, weather } = this
    meter.begin(this.timer.getDelta())
    const { clock } = this.lighting
    const { car } = this.race
    // Time stops while the car has nothing to drive on, or, after a jump, nothing to see.
    if (!this.region.update(car.x, car.z, this.isArriving ? WAIT_BUDGET : ROAD_BUDGET, this.isArriving ? this.view.distance : undefined)) {
      this.region.update(car.x, car.z, WAIT_BUDGET)
      return
    }
    this.isArriving = false
    // Together, the clock of the world does not wait for a player who looked at the map.
    if (this.company && this.drawnAt !== null) clock.update(Math.max(0, (time - this.drawnAt) / 1000 - delta))
    this.drawnAt = time
    this.followWorld()
    const { track, index } = car.road
    const { y: height } = car.position
    // Against the clock, the wind keeps its side whatever the date.
    if (this.mode === 'free') weather.setSeason(seasonOf(clock.date))
    weather.update(delta, {
      seaLevel: seaLevelTemperature(clock.day, clock.hour, weather.clouds, this.latitude),
      height,
      exposure: exposureAt(track, index, height, this.ground.treesAt(car.x, car.z), weather.windWay),
    })
    const { mildGround, coldGround, freezing, sway, rainfall, bloom, leaves, litterTint, fallen, fieldTint, paddyTint } = groundWeather
    weather.fallen = fallen.value = blendSeasons(clock.day, { grass: bloom.value, leaves: leaves.value, litter: litterTint.value, field: fieldTint.value, paddy: paddyTint.value })
    treeState.bare.value = barenessOn(clock.day)
    mildGround.value = weather.ground.mild
    coldGround.value = weather.ground.cold
    freezing.value = weather.ground.heights
    // The trees stand in the wind of the height, not in the shelter of the car.
    const bend = (windAtHeight(height) * weather.windSpeed) / STORM
    sway.value.set(weather.windWay.x * bend, weather.windWay.z * bend, sway.value.z + delta)
    rainfall.value.set(weather.rain, (rainfall.value.y + delta) % 1000)
    const roomTime = this.company ? this.company.now() - (performance.now() - time) : 0
    this.contest?.prepare()
    for (this.pending += delta; this.pending >= STEP; this.pending -= STEP) {
      this.contest?.step(roomTime - this.pending * 1000)
      this.race.step(STEP, controls)
      this.ghost?.step(this.race, controls)
    }
    const others = this.readOthers()
    this.contest?.follow(roomTime, others)
    const contest = this.contest?.read(roomTime, others) ?? null
    this.countDown(contest)
    this.convoy?.tell(car, controls, this.race.progress, roomTime - this.pending * 1000)
    this.grime = soil(this.grime, car.speed * delta, { wet: weather.wet, snow: weather.cover, earth: car.dirt, onGrass: car.road.onGrass })
    this.model.setGrime(this.grime)
    this.clutter.update(car, weather.debris * (1 - weather.cover), delta)
    meter.mark('physics')

    const contact = car.takeContact()
    const bang = this.backfire.update({ revs: car.rpm / car.spec.physics.engine.maxRpm, throttle: controls.throttle, isShifting: car.isShifting }, delta)
    this.model.update(car, controls, bang, delta)
    this.damage.update(delta)
    this.damage.showHood(this.eye.view === 'chase')
    this.world.rails.update()
    this.world.poles.update(delta)
    this.audio.update(controls, weather, contact, this.eye.rush, bang, delta)
    this.streetLights.update(this.race.car.position, this.race.car.heading)
    this.turnView(delta)
    this.eye.update(this.race.car, delta)
    if (this.garage) this.garageCamera.update(this.camera, car.position, this.garage.towardsRoad, delta)
    this.ghost?.update(car.position, this.camera.position, delta)
    this.convoy?.update(car.position, this.camera, roomTime, delta)
    if (this.convoy) this.audio.hear(this.convoy.engines)
    this.trails.update(this.race.car, controls.brake > 0, this.eye.rush, delta)
    this.model.setBeam(MathUtils.degToRad(MathUtils.lerp(cameraSettings.beam[0]!, cameraSettings.beam[1]!, this.eye.rush)))
    const scale = (this.renderer.domElement.height * this.camera.projectionMatrix.elements[5]) / 2
    this.tracks.update(this.race.car, weather)
    this.dust.update(this.race.car, weather, scale, delta)
    this.sparks.update(car, contact, delta)
    this.pad.rumble(feel(car, contact, bang))
    const open = track.isInTunnel(index) ? 0 : 1
    this.rain.update(open * weather.rain, weather, this.camera, scale, delta)
    this.snow.update(open * weather.snow, weather, this.camera, scale, delta)
    this.screenWeather.update(open * weather.rain, open * weather.snow, car.speed, delta)
    // While many lie on the ground, some still come down, more in the wind.
    const falling = MathUtils.smoothstep(weather.fallen, 0.5, 1) * shedAt(track, index, 0) * Math.min(1, 0.35 + 0.08 * weather.wind)
    this.leafFall.update(open * falling, weather, this.camera, scale, delta)
    this.bolt.update(weather, this.camera)
    this.view.update(this.camera.position)
    this.nearTrees.update(this.camera)
    this.grass.update(this.camera.position, this.camera.getWorldDirection(ahead))
    if (car.isStanding && car.road.onGrass) for (const { position } of car.wheels) this.grass.flatten(...groundUnder(car, position), car.spec.dimensions.wheelRadius * 0.6)
    this.lighting.setWeather(weather)
    this.lighting.update(delta, this.camera.position)
    const { eye, cockpit, lighting: { ambient, direct } } = this
    const isInside = eye.view === 'cockpit'
    if (isInside) {
      cockpit.update(car, controls.steer, this.screenWeather, this.lighting.night, delta)
      cockpit.aim(this.camera)
    }
    this.glow.copy(ambient.color).lerp(WHITE, 0.6).multiplyScalar(Math.min(0.8, ambient.intensity * GLOW)).convertLinearToSRGB() // the picture is in sRGB by then
    meter.mark('scene')
    this.ground.send(this.renderer)
    meter.time3D(() => {
      this.nearTrees.hideFor(() => this.mirrors.update(this.renderer, this.scene, this.camera, [this.rain.mesh, this.snow.mesh, this.leafFall.mesh], delta))
      this.renderer.render(this.scene, this.camera)
      meter.count()
      const { rush, horizon, forces } = eye
      this.screen.draw({ rush: rush * eye.ahead, horizon, isBehindCar: eye.view === 'chase', glass: isInside ? cockpit.glass : null, glow: this.glow, forces, delta }, this.screenWeather, !isInside)
      if (!isInside) return
      cockpit.draw(this.renderer, this.camera, ambient, direct)
      this.screen.smooth()
    })
    meter.mark('drawing')

    const { phase, time: elapsed, progress, driven } = this.race
    this.onFrame({
      phase,
      time: elapsed,
      speedKmh: car.speed * 3.6,
      gear: car.gear,
      rpm: car.rpm,
      progress,
      driven,
      roadName: car.road.track.nameAt(car.road.index),
      drifting: car.drifting,
      x: car.x,
      z: car.z,
      heading: car.heading,
      hour: clock.hour,
      date: clock.date.getTime(),
      shade: this.eye.tunnel * cameraSettings.tunnel.shade,
      weather: weather.name,
      height,
      temperature: weather.temperature,
      wind: { speedKmh: weather.wind * 3.6, from: weather.windFrom },
      view: this.garage?.view ?? eye.view,
      station: this.garage ? null : (this.stop?.name ?? null),
      garage: this.garage && { isDamaged: this.damage.isDamaged, grime: this.grime, tyreWear: car.strain.tyreWear, brakeWear: car.strain.brakeWear },
      strain: car.strain.impact ? car.strain.read() : null,
      ghost: this.ghost?.read(this.race) ?? null,
      others,
      said: this.convoy?.said ?? [],
      contest,
      meter: meter.reading,
    })
  }
}
