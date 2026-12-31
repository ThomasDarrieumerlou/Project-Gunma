import type { StrainId } from './game/strain'
import type { WeatherId } from './game/weather/settings'

/** One record per map, weather, effect of the wear, and for a car that drives as it came or not. The usual ones keep the name they had before there was a choice. */
export const recordName = (mapId: string, weather: WeatherId, strain: StrainId, isModified: boolean) =>
  `project-gunma:best:${mapId}${weather === 'clear' ? '' : `:${weather}`}${strain === 'light' ? '' : `:wear-${strain}`}${isModified ? ':modified' : ''}`

export function readBest(mapId: string, weather: WeatherId, strain: StrainId, isModified: boolean): number | null {
  const value = Number(localStorage.getItem(recordName(mapId, weather, strain, isModified)))
  return Number.isFinite(value) && value > 0 ? value : null
}

export function saveBest(mapId: string, weather: WeatherId, strain: StrainId, isModified: boolean, seconds: number): void {
  localStorage.setItem(recordName(mapId, weather, strain, isModified), String(seconds))
}
