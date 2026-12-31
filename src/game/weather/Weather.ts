import { MathUtils, Vector2, Vector3, Vector4 } from 'three'
import { climateSettings, freezingHeights } from './climate'
import { seasons, type Season } from './seasons'
import { weatherSettings, type WeatherChoice, type WeatherId, type WeatherSettings, type WeatherSpec } from './settings'
import { windSettings } from './wind'

const SOUND = 343 // m/s
const { degToRad, euclideanModulo, lerp, smoothstep } = MathUtils
const HALFWAY = 800 // metres: a wind and a fog as in their sheet

/** Where the weather is felt. */
export interface Place {
  /** °C at sea level, see `seaLevelTemperature`. */
  seaLevel: number
  /** Metres above the sea. */
  height: number
  /** Share of the wind that gets there, see `exposureAt`. */
  exposure: number
}

const EASED = ['rain', 'clouds', 'fog', 'wind', 'gusts', 'snow'] as const
/** One air, mild or freezing, on its way to the weather of the moment. Same numbers as in `WeatherSpec`. */
type Air = Record<(typeof EASED)[number] | 'wet' | 'puddles' | 'cover' | 'ice' | 'grip' | 'debris', number>
const createAir = (): Air => ({ rain: 0, clouds: 0, fog: 0, wind: 0, gusts: 0, snow: 0, wet: 0, puddles: 0, cover: 0, ice: 0, grip: 1, debris: 0 })
const onGround = (target: Vector4, { wet, puddles, cover, ice }: Air) => target.set(wet, puddles, cover, ice)

/** Lightning. One or two flashes, never more: a flickering screen can hurt some people. */
export interface Strike {
  /** Metres. */
  distance: number
  /** Where it falls, from -1, on the left of the view, to 1. */
  side: number
}

/**
 * The weather of the moment, where the car is: mild below, freezing above, and a mix of both in between.
 * It only gives numbers: the sky, the rain, the road, the car and the ear each follow the ones they need.
 */
export class Weather {
  /** Dead leaves on the ground, 0 to 1, by the season. The game sets it. */
  fallen = 0
  /** Where it is going. */
  id: WeatherId
  /** Where it is, as in `WeatherSpec`, at the height and in the shelter of the car. */
  rain = 0
  clouds = 0
  fog = 0
  wind = 0
  /** The same, out of any shelter. */
  windSpeed = 0
  wet = 0
  puddles = 0
  snow = 0
  cover = 0
  ice = 0
  /** Branches and stones on the roads. */
  debris = 0
  /** °C. */
  temperature = 0
  /** What lies on the ground where it is mild, and where it freezes: water, puddles, snow, ice. The heights in between. */
  readonly ground = { mild: new Vector4(), cold: new Vector4(), heights: new Vector2(1e6, 2e6) }
  /** Where the wind comes from, in degrees: 0 is north, 90 east. */
  windFrom: number
  /** Where it goes. */
  readonly windWay = new Vector3()
  /** The push of the wind on a car right now, m/s². */
  readonly gust = new Vector3()
  /** How hard the wind blows right now, 0 to 1. */
  gale = 0
  /** The last lightning. */
  strike: Strike | null = null
  /** Its light in the sky, 0 to 1. */
  flash = 0
  /** Loudness of a thunder that starts now, from 0 to 1. 0 nearly all the time. */
  thunder = 0
  /** 0 once the rain has washed the road, 1 on one that stayed dry. */
  private grease = 1
  private hold = 1
  private readonly mild = createAir()
  private readonly cold = createAir()
  private place: Place = { seaLevel: 10, height: HALFWAY, exposure: 1 }
  private hasPlace = false
  /** Of the season, in degrees. */
  private mainWind: number
  /** The player wants this one, whatever the height and the season. */
  isPicked: boolean
  private left: number
  private time = 0
  private sinceStrike = Infinity
  /** Seconds before each thunder is heard, and how loud. */
  private coming: { wait: number; loudness: number }[] = []

  constructor(
    private readonly choice: WeatherChoice = 'clear',
    private readonly settings: WeatherSettings = weatherSettings,
    private readonly random = Math.random,
    private season: Season = 'autumn',
  ) {
    this.id = choice === 'changing' ? this.pickKind() : choice
    this.isPicked = choice !== 'changing'
    this.windFrom = this.mainWind = seasons[season].wind
    this.left = this.pickTime()
    this.follow(Infinity)
    this.settle()
    this.blow(0)
    this.grease = this.wet > 0 ? 0 : 1 // it has been raining for a while
  }

  get name(): string {
    return this.settings.kinds[this.kindIn(this.freezing > 0.5 ? 'cold' : 'mild')].name
  }

  /** Of an open road, 1 when it is dry. */
  get grip(): number {
    return this.hold - this.settings.grease.loss * this.grease * Math.min(1, 2 * this.wet)
  }

  /** The next one of the list comes, then the first again. */
  skip(): void {
    const ids = this.ids
    this.id = ids[(ids.indexOf(this.id) + 1) % ids.length]!
    this.isPicked = true
    this.left = this.pickTime()
  }

  /** Takes the weather of another player. It stays for a while once they stop telling. `isNow`: without the time it takes to come. */
  obey(id: WeatherId, isPicked: boolean, isNow: boolean): void {
    this.id = id
    this.isPicked = isPicked
    this.left = this.pickTime()
    if (isNow) this.follow(Infinity)
  }

  /** A weather that follows the seasons leaves what does not belong to the new one. */
  setSeason(season: Season): void {
    if (season === this.season) return
    this.season = season
    if (this.choice === 'changing' && !seasons[season].weather[this.id]) this.left = 0
  }

  /** `delta`: seconds. */
  update(delta: number, place = this.place): void {
    if (this.choice === 'changing' && (this.left -= delta) <= 0) {
      this.id = this.pickKind(this.id)
      this.isPicked = false
      this.left = this.pickTime()
    }
    this.follow(delta)
    this.move(delta, place)
    this.settle()
    this.blow(delta)
    this.thunderstorm(delta)
  }

  /** By chance, as often as the season wants, unless one always follows the last. */
  private pickKind(except?: WeatherId): WeatherId {
    const next = except && this.settings.kinds[except].next
    if (next) return next
    const odds = (Object.entries(seasons[this.season].weather) as [WeatherId, number][]).filter(([id]) => id !== except)
    let ticket = this.random() * odds.reduce((sum, [, weight]) => sum + weight, 0)
    return (odds.find(([, weight]) => (ticket -= weight) < 0) ?? odds[0]!)[0]
  }

  private get ids(): WeatherId[] {
    return Object.keys(this.settings.kinds) as WeatherId[]
  }

  /** What the weather becomes in this air. */
  private kindIn(air: 'mild' | 'cold'): WeatherId {
    return (this.isPicked ? undefined : this.settings.kinds[this.id][air]) ?? this.id
  }

  /** Share of the freezing air where the car is, 0 to 1. The ground does the same sum in GLSL. */
  private get freezing(): number {
    return smoothstep(this.place.height, this.ground.heights.x, this.ground.heights.y)
  }

  private follow(delta: number): void {
    const { kinds, grease } = this.settings
    this.ease(this.mild, kinds[this.kindIn('mild')], delta)
    this.ease(this.cold, kinds[this.kindIn('cold')], delta)
    if (this.rain > 0.05) this.grease = approach(this.grease, 0, grease.washes, delta)
    else if (this.wet < 0.05) this.grease = 1
  }

  private ease(air: Air, spec: WeatherSpec, delta: number): void {
    const { settles } = this.settings
    for (const key of EASED) air[key] = approach(air[key], spec[key], settles.sky, delta)
    const settle = spec.wet > air.wet ? settles.wetting : settles.drying
    air.wet = approach(air.wet, spec.wet, settle, delta)
    air.puddles = approach(air.puddles, spec.puddles, 2 * (spec.puddles > air.puddles ? settles.wetting : settles.drying), delta)
    const freeze = (from: number, to: number) => (to > from ? settles.snowing : settles.melting)
    // Under snow, the road follows the snow rather than the water.
    air.grip = approach(air.grip, spec.grip, Math.max(air.cover, spec.cover) > 0.3 ? freeze(air.cover, spec.cover) : settle, delta)
    air.cover = approach(air.cover, spec.cover, freeze(air.cover, spec.cover), delta)
    air.debris = approach(air.debris, spec.debris ?? 0, (spec.debris ?? 0) > air.debris ? settles.falling : settles.clearing, delta)
    air.ice = approach(air.ice, spec.ice, freeze(air.ice, spec.ice), delta)
  }

  /** The first place is taken as it is, the next ones without a jerk. */
  private move(delta: number, { seaLevel, height, exposure }: Place): void {
    const wait = this.hasPlace ? delta : Infinity
    this.hasPlace = true
    this.place = {
      seaLevel: approach(this.place.seaLevel, seaLevel, climateSettings.settles, wait),
      height,
      exposure: approach(this.place.exposure, exposure, 1.5, wait),
    }
  }

  /** The two airs, mixed where the car is. */
  private settle(): void {
    const { mild, cold, ground, place, settings: { mist, kinds } } = this
    ground.heights.set(...freezingHeights(place.seaLevel))
    onGround(ground.mild, mild)
    onGround(ground.cold, cold)
    const share = this.freezing
    const mix = (key: keyof Air) => lerp(mild[key], cold[key], share)
    for (const key of ['rain', 'clouds', 'snow', 'wet', 'puddles', 'cover', 'ice', 'debris'] as const) this[key] = mix(key)
    this.hold = mix('grip')
    this.windSpeed = mix('wind')
    this.wind = this.windSpeed * place.exposure
    this.fog = mix('fog') * lerp(mist.valley, mist.summit, smoothstep(place.height, ...mist.heights))
    const [least, most] = (this.isPicked && kinds[this.id].needs) || [-Infinity, Infinity]
    this.temperature = MathUtils.clamp(place.seaLevel - climateSettings.lapse * place.height, least, most)
  }

  /** Slow swells that never quite repeat, from a side that wanders. */
  private blow(delta: number): void {
    this.time += delta
    const wave = (hertz: number) => Math.sin(2 * Math.PI * hertz * this.time)
    const turn = euclideanModulo(seasons[this.season].wind - this.mainWind + 180, 360) - 180 // the short way
    this.mainWind = approach(this.mainWind, this.mainWind + turn, windSettings.turns, delta)
    this.windFrom = this.mainWind + windSettings.wanders * (0.65 * wave(0.004) + 0.35 * wave(0.011))
    const from = degToRad(this.windFrom)
    this.windWay.set(-Math.sin(from), 0, Math.cos(from))
    const swell = Math.max(0, 0.4 + 0.3 * wave(0.07) + 0.2 * wave(0.19) + 0.1 * wave(0.53))
    const push = lerp(this.mild.gusts, this.cold.gusts, this.freezing) * this.place.exposure
    this.gust.copy(this.windWay).multiplyScalar(push * swell)
    this.gale = Math.min(1, push / 2.5) * swell
  }

  private thunderstorm(delta: number): void {
    const { kinds, strikes: [near, far] } = this.settings
    this.sinceStrike += delta
    if (this.rain > 0.5 && this.sinceStrike > 2 && this.random() < (kinds[this.id].lightning / 60) * delta) {
      const share = this.random()
      const distance = lerp(near, far, share)
      this.strike = { distance, side: 2 * this.random() - 1 }
      this.sinceStrike = 0
      this.coming.push({ wait: distance / SOUND, loudness: lerp(1, 0.3, share) })
    }
    const pulse = (from: number, fades: number) => (this.sinceStrike < from ? 0 : Math.exp((from - this.sinceStrike) / fades))
    this.flash = this.strike ? Math.max(pulse(0, 0.07), 0.7 * pulse(0.2, 0.14)) * MathUtils.mapLinear(this.strike.distance, near, far, 1, 0.35) : 0
    for (const thunder of this.coming) thunder.wait -= delta
    this.thunder = this.coming.reduce((loudest, { wait, loudness }) => (wait <= 0 ? Math.max(loudest, loudness) : loudest), 0)
    this.coming = this.coming.filter(({ wait }) => wait > 0)
  }

  private pickTime(): number {
    return lerp(...this.settings.lasts, this.random())
  }
}

/** Goes most of the way to `target` in `seconds`. */
const approach = (value: number, target: number, seconds: number, delta: number) => lerp(value, target, 1 - Math.exp(-delta / seconds))
