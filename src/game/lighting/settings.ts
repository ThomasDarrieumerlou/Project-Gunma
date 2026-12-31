/** What to change to get another light. Colours are hexadecimal, intensities have no unit: 0 is off. */
export interface LightingSettings {
  time: {
    /** Hour at the start of a game, 0 to 24. */
    start: number
    /** Game minutes per real second. 1: a day lasts 24 minutes. 0: time stands still. */
    speed: number
    /** First day of a game, year-month-day. The date sets the season, when the sun rises and how high it goes. */
    date: string
    /** Days that the calendar goes ahead each midnight. 7: a season lasts 13 nights. 1: the real calendar. */
    daysPerNight: number
  }
  /** By height of the sun in degrees, lowest first. In between, everything blends. */
  stages: Stage[]
  /** Heights of the sun between which everything that shines at night comes on: headlights, street lamps, windows. */
  lightsOn: { from: number; full: number }
  /** Same for the moon and the stars, which come out later. */
  starsOut: { from: number; full: number }
  /** Height of the sun below which the moon takes over. Its stage must have no `direct` light. */
  moonrise: number
  /** Colour of the light of the moon. */
  moon: number
}

export interface Stage {
  sun: number
  zenith: number
  /** Also the colour of the fog. */
  horizon: number
  fog: number
  /** Light from everywhere: what is seen in the shade, or far from any lamp. */
  ambient: number
  /** Light from the sun, or from the moon at night. */
  direct: number
  sunColor: number
}

export const lightingSettings: LightingSettings = {
  time: { start: 22, speed: 1, date: '2026-10-15', daysPerNight: 7 }, // the menu picks another date
  stages: [
    { sun: -12, zenith: 0x02040a, horizon: 0x070b15, fog: 0.0045, ambient: 0.2, direct: 0.18, sunColor: 0xff7a3a },
    { sun: -7, zenith: 0x0a1430, horizon: 0x262c48, fog: 0.004, ambient: 0.4, direct: 0.08, sunColor: 0xff7a3a },
    { sun: -4, zenith: 0x18284f, horizon: 0x6b4a55, fog: 0.0035, ambient: 0.65, direct: 0, sunColor: 0xff7a3a },
    { sun: 0, zenith: 0x34548a, horizon: 0xdd8a58, fog: 0.003, ambient: 1.3, direct: 0.9, sunColor: 0xff8a4a },
    { sun: 8, zenith: 0x3f74b5, horizon: 0xe6c6a0, fog: 0.0024, ambient: 2.1, direct: 2.6, sunColor: 0xffc890 },
    { sun: 25, zenith: 0x2f6fbd, horizon: 0xb8d0e4, fog: 0.0018, ambient: 2.7, direct: 4, sunColor: 0xfff2df },
  ],
  lightsOn: { from: 4, full: -3 },
  starsOut: { from: -5, full: -12 },
  moonrise: -4,
  moon: 0x9db8e8,
}
