import { Color, DirectionalLight, FogExp2, HemisphereLight, MathUtils, Mesh, type Material, type Scene, type Vector3 } from 'three'
import { Clock } from './Clock'
import './lightReach'
import { lightingSettings, type LightingSettings, type Stage } from './settings'
import { viewSettings } from '../view/settings'
import { SkyDome } from './SkyDome'
import { sunDirection, type Site } from './sun'

const FAR = 100
/** What clouds that hide the whole sky take away, as shares: from the sun or the moon, from the light around, from the colour of the sky. */
const OVERCAST = { direct: 0.92, ambient: 0.35, sky: 0.35 }
/** A lightning: its colour, how much it lights the sky, and everything under it. */
const FLASH = { color: 0xb8c8ff, sky: 0.4, ambient: 1.6 }
/** Densities of the fog from which it starts to hide the sky, and hides it all. */
const VEIL = [0.006, 0.014] as const
const HIDDEN = 1.6 // density of the fog times the distance: from there, nothing is seen to appear

/** Anything that shines at night. `level` goes from 0, by day, to 1. */
export interface NightLight {
  setNight(level: number): void
}

/** Makes a glowing material shine at night only, at the intensity it has now. `Lighting.add` then takes care of it. */
export function shineAtNight<Glowing extends Material & { emissiveIntensity: number }>(material: Glowing): Glowing {
  material.userData.nightIntensity = material.emissiveIntensity
  return material
}

/** All the natural light of a scene, following the clock. It tells the artificial lights when to come on. */
export class Lighting {
  readonly clock: Clock
  private readonly sky = new SkyDome()
  /** The sun by day, the moon at night: a single light, since each one costs on every pixel. */
  readonly direct = new DirectionalLight()
  readonly ambient = new HemisphereLight(0x8aa4d6, 0x1a2018)
  private readonly fog = new FogExp2(0)
  private readonly nightLights = new Set<NightLight>()
  private clouds = 0
  private mist = 0
  private flash = 0

  constructor(
    private readonly scene: Scene,
    private readonly site: Site,
    private readonly settings: LightingSettings = lightingSettings,
    /** Metres: nothing is drawn further. */
    private readonly distance = viewSettings.distance,
  ) {
    this.sky.setDistance(distance)
    this.clock = new Clock(settings.time.start, settings.time.speed, settings.time.date, settings.time.daysPerNight)
    scene.fog = this.fog
    scene.add(this.ambient, this.direct, this.sky.root)
    this.apply(this.clock.hour)
  }

  /** Switches these lights on at night, and every material of the scene marked by `shineAtNight`. */
  add(...lights: NightLight[]): void {
    for (const light of lights) this.nightLights.add(light)
    const materials = new Set<Material & { emissiveIntensity: number }>()
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return
      for (const material of [object.material].flat()) if (material.userData.nightIntensity) materials.add(material)
    })
    for (const material of materials) {
      this.nightLights.add({ setNight: (level) => (material.emissiveIntensity = material.userData.nightIntensity * level) })
    }
    this.apply(this.clock.hour)
  }

  /** `clouds` and `flash`, the light of a lightning: 0 to 1. `fog`: its density, when the hour does not bring a thicker one. Seen from the next `update`. */
  setWeather({ clouds, fog, flash }: { clouds: number; fog: number; flash: number }): void {
    this.flash = flash
    this.clouds = clouds
    this.mist = fog
  }

  /** `delta`: real seconds. */
  update(delta: number, camera: Vector3): void {
    this.clock.update(delta)
    this.apply(this.clock.hour)
    this.sky.root.position.copy(camera)
  }

  /** 0 by day, 1 at night. */
  night = 0

  /** Runs `draw` in the light of another hour, without clouds, sky nor fog. The clock does not move. */
  drawAt(hour: number, draw: () => void): void {
    const { clouds, flash } = this
    this.clouds = this.flash = 0
    this.apply(hour)
    Object.assign(this, { clouds, flash })
    this.fog.density = 0 // not taken away: every shader would be built again without it, which takes seconds
    this.sky.root.visible = false
    draw()
    this.sky.root.visible = true
    this.apply(this.clock.hour)
  }

  private apply(hour: number): void {
    const { sky, direct, ambient, fog, settings, clouds } = this
    sunDirection(this.site, this.clock.day, hour, sky.sun)
    const height = MathUtils.radToDeg(Math.asin(sky.sun.y))
    const [low, high, share] = findStages(settings.stages, height)
    const blend = (key: keyof Stage) => MathUtils.lerp(low[key], high[key], share)
    const blendColor = (target: Color, key: 'zenith' | 'horizon' | 'sunColor') => target.set(low[key]).lerp(mixed.set(high[key]), share)

    blendColor(sky.zenith, 'zenith')
    blendColor(sky.horizon, 'horizon')
    // Under the clouds, the whole sky has the brightness of the horizon, without its colour.
    const grey = luminance(sky.horizon) * (1 - OVERCAST.sky * clouds)
    sky.horizon.lerp(mixed.setRGB(0.95 * grey, grey, 1.05 * grey), clouds)
    sky.zenith.lerp(mixed.multiplyScalar(0.8), clouds)
    const veil = MathUtils.smoothstep(this.mist, ...VEIL)
    sky.zenith.lerp(sky.horizon, veil)
    sky.zenith.add(mixed.set(FLASH.color).multiplyScalar(FLASH.sky * this.flash))
    sky.horizon.add(mixed)
    fog.color.copy(sky.horizon)
    fog.density = Math.max(blend('fog'), this.mist, HIDDEN / this.distance)
    ambient.intensity = blend('ambient') * (1 - OVERCAST.ambient * clouds) + FLASH.ambient * this.flash
    direct.intensity = blend('direct') * (1 - OVERCAST.direct * clouds)
    blendColor(sky.sunColor, 'sunColor')
    const isMoon = height < settings.moonrise
    if (isMoon) direct.color.set(settings.moon)
    else direct.color.copy(sky.sunColor)
    direct.position.copy(sky.sun).multiplyScalar(isMoon ? -FAR : FAR) // a full moon, opposite the sun

    const reached = ({ from, full }: { from: number; full: number }) => MathUtils.smoothstep(-height, -from, -full)
    sky.sunColor.multiplyScalar(1 - clouds)
    sky.setStars(reached(settings.starsOut) * (1 - clouds) * (1 - veil))
    this.night = reached(settings.lightsOn)
    for (const light of this.nightLights) light.setNight(this.night)
  }
}

const mixed = new Color()
const luminance = ({ r, g, b }: Color) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** The two stages around a height of the sun, and how far it is from the first to the second. */
function findStages(stages: Stage[], height: number): [low: Stage, high: Stage, share: number] {
  const above = stages.findIndex(({ sun }) => sun > height)
  const high = stages[above < 0 ? stages.length - 1 : above]!
  const low = stages[above < 0 ? stages.length - 1 : Math.max(0, above - 1)]!
  return [low, high, low === high ? 0 : (height - low.sun) / (high.sun - low.sun)]
}
