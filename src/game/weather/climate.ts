import { MathUtils } from 'three'

export const climateSettings = {
  /** Mean of each month at sea level, in °C, at `latitude`: Maebashi, the closest town to Mount Haruna. */
  months: [4.4, 5.2, 8.6, 14.1, 19.3, 22.8, 26.5, 27.5, 23.6, 17.8, 11.9, 6.8],
  latitude: 36.4,
  /** Degrees lost for each degree of latitude to the north. */
  north: 1,
  /** Degrees lost for each metre up. */
  lapse: 0.0065,
  /** Degrees above and below the mean, in the afternoon and before dawn, under a clear sky. Clouds take their share away. */
  day: 4.5,
  clouds: 0.75,
  /** Rain is all snow below the first, and all rain above the second. */
  freezing: [0.5, 2.5] as [number, number],
  /** Seconds the air takes to follow, when the player jumps to another hour. */
  settles: 8,
}

const HOTTEST = 14 // hour
const MONTH = 365 / 12

/** °C at sea level. `day`: of the year, from 1. */
export function seaLevelTemperature(day: number, hour: number, clouds: number, latitude: number, settings = climateSettings): number {
  const at = day / MONTH - 0.5 // whole in the middle of a month
  const month = Math.floor(at)
  const mean = (i: number) => settings.months[MathUtils.euclideanModulo(i, 12)]!
  const swing = settings.day * (1 - settings.clouds * clouds) * Math.cos(((hour - HOTTEST) / 12) * Math.PI)
  return MathUtils.lerp(mean(month), mean(month + 1), at - month) + swing - settings.north * (latitude - settings.latitude)
}

/** Heights between which rain turns into snow: all rain below the first, all snow above the second. */
export function freezingHeights(seaLevel: number, { freezing: [cold, mild], lapse } = climateSettings): [low: number, high: number] {
  return [(seaLevel - mild) / lapse, (seaLevel - cold) / lapse]
}
