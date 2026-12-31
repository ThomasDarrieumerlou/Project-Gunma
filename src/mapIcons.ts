import type { LandmarkKind, MapData, Place } from './game/track'
import type { Glyph } from './map/glyphs'

type RoadCategory = 'place' | 'race' | 'parking' | 'bridge' | 'crossing' | 'stop'
export type IconCategory = RoadCategory | LandmarkKind

export interface IconStyle {
  /** In the filters. */
  label: string
  /** Name of an icon that has none. */
  single: string
  symbol: Glyph
  color: string
  /** Until the player chooses otherwise. */
  isShown: boolean
}

/** Every kind of icon of the map, in the order of the filters. To add one: a line here, and where `listIcons` finds it. */
export const iconStyles: Record<IconCategory, IconStyle> = {
  place: { label: 'Lieux et arrêts', single: 'Lieu', symbol: 'place', color: '#1967d2', isShown: true },
  race: { label: 'Départ et arrivée', single: 'Chrono', symbol: 'flag', color: '#202124', isShown: true },
  parking: { label: 'Parkings', single: 'Parking', symbol: 'parking', color: '#4a6fb5', isShown: true },
  info: { label: 'Informations', single: 'Bureau d’information', symbol: 'info', color: '#1a73a8', isShown: true },
  viewpoint: { label: 'Points de vue', single: 'Point de vue', symbol: 'viewpoint', color: '#0f8a80', isShown: true },
  bath: { label: 'Bains (onsen)', single: 'Bain', symbol: 'bath', color: '#c2456b', isShown: true },
  shrine: { label: 'Sanctuaires et temples', single: 'Sanctuaire', symbol: 'shrine', color: '#6b7280', isShown: true },
  ropeway: { label: 'Téléphérique', single: 'Station de téléphérique', symbol: 'ropeway', color: '#1967d2', isShown: true },
  fuel: { label: 'Stations-service', single: 'Station-service', symbol: 'fuel', color: '#3f6fc4', isShown: true },
  sight: { label: 'Curiosités', single: 'Curiosité', symbol: 'camera', color: '#0f8a80', isShown: false },
  museum: { label: 'Musées', single: 'Musée', symbol: 'museum', color: '#0f8a80', isShown: false },
  park: { label: 'Parcs', single: 'Parc', symbol: 'tree', color: '#2e7d43', isShown: false },
  waterfall: { label: 'Cascades', single: 'Cascade', symbol: 'waterfall', color: '#0f8a80', isShown: true },
  peak: { label: 'Sommets', single: 'Sommet', symbol: 'peak', color: '#2e7d43', isShown: false },
  hotel: { label: 'Hôtels', single: 'Hôtel', symbol: 'bed', color: '#c2456b', isShown: false },
  food: { label: 'Restaurants et cafés', single: 'Restaurant', symbol: 'food', color: '#c4570a', isShown: false },
  shop: { label: 'Supérettes', single: 'Supérette', symbol: 'shop', color: '#3f6fc4', isShown: false },
  toilets: { label: 'Toilettes', single: 'Toilettes', symbol: 'toilets', color: '#6b7280', isShown: false },
  bridge: { label: 'Ponts', single: 'Pont', symbol: 'bridge', color: '#6b7280', isShown: false },
  crossing: { label: 'Passages piétons', single: 'Passage piéton', symbol: 'walk', color: '#6b7280', isShown: false },
  stop: { label: 'Stops', single: 'Stop', symbol: 'stop', color: '#c5221f', isShown: false },
}
export const iconCategories = Object.keys(iconStyles) as IconCategory[]

/** A spot of the map. `road` and `index` are where a car is sent. */
export interface Spot extends Place {
  x: number
  z: number
  /** A line under the name. */
  detail?: string
  /** None for a mere spot of a road. */
  category?: IconCategory
}

export interface MapIcon extends Spot {
  category: IconCategory
}

/** Everything that can be shown on the map. */
export function listIcons({ roads, places, parkings, landmarks, stage }: Pick<MapData, 'roads' | 'places' | 'parkings' | 'landmarks' | 'stage'>, nearest: (x: number, z: number) => Pick<Place, 'road' | 'index'> | null): MapIcon[] {
  const onRoad = (category: IconCategory, road: number, index: number, place: Partial<Place> = {}): MapIcon => {
    const [x, , z] = roads[road]!.points[index]!
    return { name: iconStyles[category].single, localName: null, ...place, category, road, index, x, z }
  }
  const isRace = ({ road, index }: Place) => road === 0 && (index === stage.from || index === stage.to)
  return [
    ...places.map((place) => onRoad(isRace(place) ? 'race' : 'place', place.road, place.index, place)),
    ...parkings.filter(({ isStation }) => !isStation).flatMap(({ name, outline, ways, stalls, access }) => {
      const x = outline.reduce((sum, p) => sum + p[0], 0) / outline.length
      const z = outline.reduce((sum, p) => sum + p[1], 0) / outline.length
      const spot = nearest(...(ways[0]?.[0] ?? [x, z]))
      const detail = [stalls.length ? `${stalls.length} places` : '', access ? '' : 'sans accès depuis les routes du jeu'].filter(Boolean).join(', ')
      return spot ? [{ ...spot, category: 'parking' as const, name: name ? `Parking ${name}` : iconStyles.parking.single, localName: null, x, z, detail }] : []
    }),
    ...landmarks.map(({ kind, name, localName, at: [x, z], road, index }) => ({ category: kind, name: name ?? iconStyles[kind].single, localName, road, index, x, z })),
    ...roads.flatMap((data, road) => [
      ...data.bridges.map(({ from, to }) => onRoad('bridge', road, (from + to) >> 1)),
      ...data.crossings.map((at) => onRoad('crossing', road, at)),
      ...data.stopLines.map(({ at }) => onRoad('stop', road, at)),
    ]),
  ]
}

const STORED = 'map-icons'

/** The categories shown, as the player left them. */
export function loadShown(storage: Pick<Storage, 'getItem'> = localStorage): Set<IconCategory> {
  let chosen: Partial<Record<IconCategory, boolean>> = {}
  try {
    chosen = JSON.parse(storage.getItem(STORED) ?? '{}') ?? {}
  } catch {
    // Unreadable: as for a new player.
  }
  return new Set(iconCategories.filter((category) => chosen[category] ?? iconStyles[category].isShown))
}

export function saveShown(shown: ReadonlySet<IconCategory>, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(STORED, JSON.stringify(Object.fromEntries(iconCategories.map((category) => [category, shown.has(category)]))))
}
