import { MathUtils, Vector3 } from 'three'

const TILT = 23.44 // of the Earth, in degrees
const SOLSTICE = 172 // day of the year when the sun is the highest
const ZONE = 15 // degrees of longitude per hour

/** Where on Earth, in degrees. */
export interface Site {
  lat: number
  lon: number
}

/** Unit vector towards the sun: x east, y up, z south. `hour` is the local legal time, `day` that of the year. */
export function sunDirection({ lat, lon }: Site, day: number, hour: number, target = new Vector3()): Vector3 {
  const { sin, cos } = Math
  const latitude = MathUtils.degToRad(lat)
  const declination = MathUtils.degToRad(TILT) * cos((2 * Math.PI * (day - SOLSTICE)) / 365)
  const legalNoon = Math.round(lon / ZONE) * ZONE
  const angle = MathUtils.degToRad((hour - 12) * ZONE + lon - legalNoon) // 0 when the sun is due south
  return target.set(
    -cos(declination) * sin(angle),
    sin(latitude) * sin(declination) + cos(latitude) * cos(declination) * cos(angle),
    sin(latitude) * cos(declination) * cos(angle) - cos(latitude) * sin(declination),
  )
}
