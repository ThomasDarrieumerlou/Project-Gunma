export type WeatherId = 'ice' | 'lightSnow' | 'snow' | 'blizzard' | 'clear' | 'fog' | 'drizzle' | 'rain' | 'downpour' | 'storm' | 'afterStorm'
/** What the player picks: one weather for the whole game, or those of the season, one after another. */
export type WeatherChoice = WeatherId | 'changing'

/** One weather. Every number is a share from 0 to 1, unless told otherwise. */
export interface WeatherSpec {
  name: string
  /** How much rain falls. */
  rain: number
  /** How wet the roads get. */
  wet: number
  /** How far the puddles spread, from the hollows of the road. */
  puddles: number
  /** Grip left on a road this wet, for bends, brakes and engine. 1 is a dry road. Puddles take more, see `Handling`. */
  grip: number
  /** 1 hides the sun, the moon and the stars. */
  clouds: number
  /** Density of the fog, when the hour does not bring a thicker one. 0.002 is a clear day, 0.014 hides all at 150 m. See also `mist`. */
  fog: number
  /** m/s, halfway up. It slants the rain and the snow. Heights, bridges, hills and woods change it: see `windSettings`. */
  wind: number
  /** m/s²: hardest push of the wind on a car. */
  gusts: number
  /** Flashes per minute. */
  lightning: number
  /** How much snow falls. */
  snow: number
  /** How much of the ground it covers. */
  cover: number
  /** How far black ice spreads, from the places that freeze first: bridges, shade and hollows. It takes grip on top of `grip`, see `Handling`. */
  ice: number
  /** Branches and stones on the roads. None without it. */
  debris?: number
  /** What always comes after it. */
  next?: WeatherId
  /** What it is where the air is mild, and where it freezes: rain below, snow above. Without it, it stays the same. */
  mild?: WeatherId
  cold?: WeatherId
  /** °C it needs, when the player picks it: the thermometer then follows, whatever the season. */
  needs?: [least: number, most: number]
}

export interface WeatherSettings {
  /** In the order of the menu. Which ones come by themselves depends on the season: see `seasons`. */
  kinds: Record<WeatherId, WeatherSpec>
  /**
   * Seconds to go most of the way to the next weather: the sky, a road getting wet, a road drying, snow
   * covering the ground, snow or ice melting. Puddles take twice as long as the road.
   */
  settles: { /** Branches and stones, that fall then get cleared. */ falling: number; clearing: number; sky: number; wetting: number; drying: number; snowing: number; melting: number }
  /** Grip lost at the start of the rain, until it has washed the dust of the road away, and the seconds this takes. */
  grease: { loss: number; washes: number }
  /** Share of the fog in a valley and on a height, and the metres where these are. */
  mist: { valley: number; summit: number; heights: [number, number] }
  /** Shortest and longest time of each weather when it changes, in seconds. */
  lasts: [number, number]
  /** Closest and furthest lightning, in metres. The thunder comes later, at the speed of sound. */
  strikes: [number, number]
}

export const weatherSettings: WeatherSettings = {
  kinds: {
    ice: { name: 'Verglas', rain: 0, wet: 0, puddles: 0, grip: 0.85, clouds: 0.3, fog: 0.0026, wind: 1, gusts: 0.1, lightning: 0, snow: 0, cover: 0.25, ice: 1, mild: 'clear', needs: [-30, 0] },
    lightSnow: { name: 'Neige légère', rain: 0, wet: 0.3, puddles: 0, grip: 0.55, clouds: 0.85, fog: 0.0035, wind: 1.5, gusts: 0.15, lightning: 0, snow: 0.35, cover: 0.85, ice: 0, mild: 'drizzle', needs: [-30, 0] },
    snow: { name: 'Neige', rain: 0, wet: 0.3, puddles: 0, grip: 0.5, clouds: 1, fog: 0.005, wind: 3, gusts: 0.4, lightning: 0, snow: 0.7, cover: 1, ice: 0, mild: 'rain', needs: [-30, 0] },
    blizzard: { name: 'Tempête de neige', rain: 0, wet: 0.3, puddles: 0, grip: 0.48, clouds: 1, fog: 0.008, wind: 8, gusts: 1.8, lightning: 0, snow: 1, cover: 1, ice: 0, mild: 'downpour', needs: [-30, 0] },
    clear: { name: 'Temps sec', rain: 0, wet: 0, puddles: 0, grip: 1, clouds: 0, fog: 0, wind: 1.5, gusts: 0.15, lightning: 0, snow: 0, cover: 0, ice: 0 },
    fog: { name: 'Brouillard', rain: 0, wet: 0.25, puddles: 0, grip: 0.95, clouds: 0.85, fog: 0.014, wind: 0.4, gusts: 0, lightning: 0, snow: 0, cover: 0, ice: 0 },
    drizzle: { name: 'Pluie fine', rain: 0.25, wet: 0.5, puddles: 0.2, grip: 0.9, clouds: 0.75, fog: 0.0026, wind: 2, gusts: 0.15, lightning: 0, snow: 0, cover: 0, ice: 0, cold: 'lightSnow', needs: [3, 50] },
    rain: { name: 'Pluie', rain: 0.6, wet: 0.85, puddles: 0.55, grip: 0.8, clouds: 0.95, fog: 0.0036, wind: 3.5, gusts: 0.4, lightning: 0, snow: 0, cover: 0, ice: 0, cold: 'snow', needs: [3, 50] },
    downpour: { name: 'Forte pluie', rain: 1, wet: 1, puddles: 0.85, grip: 0.65, clouds: 1, fog: 0.006, wind: 5.5, gusts: 0.9, lightning: 0, snow: 0, cover: 0, ice: 0, debris: 0.15, cold: 'blizzard', needs: [3, 50] },
    storm: { name: 'Orage', rain: 1, wet: 1, puddles: 1, grip: 0.6, clouds: 1, fog: 0.005, wind: 9, gusts: 2.5, lightning: 5, snow: 0, cover: 0, ice: 0, debris: 1, next: 'afterStorm', cold: 'blizzard', needs: [3, 50] },
    // The air is still and the ground steams.
    afterStorm: { name: 'Après l\'orage', rain: 0, wet: 0.7, puddles: 0.8, grip: 0.8, clouds: 0.6, fog: 0.0085, wind: 0.6, gusts: 0.05, lightning: 0, snow: 0, cover: 0, ice: 0, debris: 1, cold: 'fog', needs: [3, 50] },
  },
  settles: { falling: 30, clearing: 120, sky: 6, wetting: 12, drying: 45, snowing: 40, melting: 45 },
  grease: { loss: 0.05, washes: 40 },
  mist: { valley: 0.6, summit: 1.15, heights: [450, 1050] },
  lasts: [120, 300],
  strikes: [350, 3500],
}
