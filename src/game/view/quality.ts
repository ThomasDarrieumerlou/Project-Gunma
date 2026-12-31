import { viewSettings, type ViewSettings } from './settings'

export type QualityId = 'low' | 'medium' | 'high'

/** How much the graphics card is asked. Read once, when a game starts. */
export interface Quality {
  name: string
  view: ViewSettings
  /** Smooth edges: a last look at the picture, four times cheaper than drawing four times each dot. */
  smooth: boolean
  /** Street lamps that really light the road at once, the closest ones. Each one costs on every pixel. */
  streetLights: number
  /** Pixels of the reflection in a road mirror, 0 for none. */
  mirrors: number
  /** Drops of rain around the camera, under the heaviest rain. */
  drops: number
}

export const qualities: Record<QualityId, Quality> = {
  low: {
    name: 'Basse',
    view: {
      ...viewSettings,
      distance: 550,
      margin: 100,
      details: [{ from: 200, step: 2 }, { from: 350, step: 4 }],
      resolution: { ...viewSettings.resolution, levels: [1, 0.85, 0.7, 0.55], maxRatio: 1 },
    },
    smooth: false,
    streetLights: 2,
    mirrors: 0,
    drops: 2000,
  },
  medium: {
    name: 'Moyenne',
    view: { ...viewSettings, distance: 700, details: [{ from: 250, step: 2 }, { from: 450, step: 4 }], resolution: { ...viewSettings.resolution, maxRatio: 1.5 } },
    smooth: true,
    streetLights: 3,
    mirrors: 160,
    drops: 4000,
  },
  high: { name: 'Élevée', view: viewSettings, smooth: true, streetLights: 4, mirrors: 256, drops: 7000 },
}
