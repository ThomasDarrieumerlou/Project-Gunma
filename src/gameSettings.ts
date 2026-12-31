import { reactive, watch } from 'vue'
import type { GameMode } from './game/race'
import { strainLevels, type StrainId } from './game/strain'
import { viewIds, type ViewId } from './game/view/cameraSettings'
import { plantLevels, type PlantLevelId } from './game/scenery/plants/plantSettings'
import { drawings, type DrawingId } from './game/view/drawing'
import { qualities, type QualityId } from './game/view/quality'
import { weatherSettings, type WeatherChoice, type WeatherId } from './game/weather/settings'

export interface GameSettings {
  weather: WeatherChoice
  /** Month in which a game starts, 1 to 12. 0 is today. */
  month: number
  quality: QualityId
  /** How much real grass, and how far the trees have their branches. */
  plants: PlantLevelId
  drawing: DrawingId
  /** Changed during the game. */
  view: ViewId
  /** How much hot or worn tyres and brakes change the car. */
  strain: StrainId
  /** Of the gamepad. */
  vibration: boolean
  /** The best run drives along, against the clock. */
  ghost: boolean
}

const KEY = 'project-gunma:game'

function read(): GameSettings {
  const settings: GameSettings = { weather: 'changing', month: 0, quality: 'high', plants: 'high', drawing: 'manga', view: 'chase', strain: 'light', vibration: true, ghost: true }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<GameSettings>
    if (saved.weather === 'changing' || (saved.weather && saved.weather in weatherSettings.kinds)) settings.weather = saved.weather
    if (Number.isInteger(saved.month) && saved.month! >= 0 && saved.month! <= 12) settings.month = saved.month!
    if (saved.quality && saved.quality in qualities) settings.quality = saved.quality
    if (saved.plants && saved.plants in plantLevels) settings.plants = saved.plants
    if (saved.drawing && saved.drawing in drawings) settings.drawing = saved.drawing
    if (saved.strain && saved.strain in strainLevels) settings.strain = saved.strain
    if (typeof saved.vibration === 'boolean') settings.vibration = saved.vibration
    if (typeof saved.ghost === 'boolean') settings.ghost = saved.ghost
    if (viewIds.includes(saved.view!)) settings.view = saved.view!
  } catch {
    // Nothing readable: the settings above.
  }
  return settings
}

/** Picked in the menu, and kept from one game to the next. */
export const gameSettings = reactive(read())
watch(gameSettings, (settings) => localStorage.setItem(KEY, JSON.stringify(settings)))

/** What only the start of a game reads: another value asks for another game. */
export const startSettings = (): string => {
  const { weather, month, quality, plants, drawing, strain } = gameSettings
  return [weather, month, quality, plants, drawing, strain].join()
}

/** Against the clock, a weather that changes would make times impossible to compare: the road is dry. */
export const raceWeather = (choice: WeatherChoice): WeatherId => (choice === 'changing' ? 'clear' : choice)
export const weatherFor = (mode: GameMode): WeatherChoice => (mode === 'race' ? raceWeather(gameSettings.weather) : gameSettings.weather)

/** First day of a game, year-month-day: today, or the middle of the month picked. */
export function startDate(month: number, now = new Date()): string {
  const day = month ? 15 : now.getDate()
  return [now.getFullYear(), month || now.getMonth() + 1, day].map((n) => String(n).padStart(2, '0')).join('-')
}
