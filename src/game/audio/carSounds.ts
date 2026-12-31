import { SOILS } from '../roadsides'
import type { CarState, SoundSpec } from './sound'

const upTo = (value: number, full: number) => Math.min(1, value / full)
/** The note of grooves.wav. */
const GROOVES_HERTZ = 220
const NEAR = 0.75 // loudness from which a thunder cracks rather than rolls
/** On water, snow, ice or earth, tyres slide nearly without a cry. */
const squeal = ({ wet, cover, ice, dirt }: CarState) => 1 - 0.85 * Math.max(wet, cover, ice, dirt)
/** What the wheels roll on, off the asphalt: a dirt track sounds like gravel. */
const groundOf = ({ onGrass, soil }: CarState) => (onGrass ? soil : 'gravel')
/** Snow covers the noise of what is under it. */
const hush = ({ cover }: CarState) => 1 - 0.7 * cover ** 2

/**
 * Every sound of a car but its engine. A new one is an entry here and a file in public/sounds.
 * Foot up, road and wind are most of what is heard, as in a real car.
 */
export const carSounds: Record<string, SoundSpec> = {
  road: {
    kind: 'loop',
    source: '/sounds/road.wav',
    volume: (car) => (car.onGrass ? 0.4 : 0.95) * upTo(car.speed, 32) ** 0.8 * hush(car),
    pitch: ({ speed }) => 0.7 + 0.45 * upTo(speed, 40),
    isMuffled: true,
  },
  // Water squeezed out by the tyres.
  wetRoad: {
    kind: 'loop',
    source: '/sounds/tyres-wet.wav',
    volume: ({ wet, puddle, speed, onGrass }) => (onGrass ? 0 : 0.6 * wet * upTo(speed, 30) + 0.7 * puddle),
    pitch: ({ speed }) => 0.8 + 0.3 * upTo(speed, 40),
    isMuffled: true,
  },
  // Snow crushed under the tyres.
  snow: {
    kind: 'loop',
    source: '/sounds/tyres-snow.wav',
    volume: ({ cover, speed }) => 0.9 * cover ** 2 * upTo(speed, 14),
    pitch: ({ speed }) => 0.85 + 0.4 * upTo(speed, 35),
    isMuffled: true,
  },
  rain: {
    kind: 'loop',
    source: '/sounds/rain.wav',
    volume: ({ rain }) => 0.6 * rain ** 0.7,
    pitch: ({ rain }) => 0.9 + 0.15 * rain,
    lowPass: ({ rain }) => 4000 + 10_000 * rain,
  },
  gale: {
    kind: 'loop',
    source: '/sounds/wind.wav',
    volume: ({ gale }) => 0.7 * gale,
    pitch: ({ gale }) => 0.55 + 0.25 * gale,
    lowPass: ({ gale }) => 500 + 1500 * gale,
  },
  thunderNear: { kind: 'hit', source: '/sounds/thunder-near.wav', volume: ({ thunder }) => (thunder > NEAR ? thunder : 0), rest: 1 },
  thunderFar: { kind: 'hit', source: '/sounds/thunder-far.wav', volume: ({ thunder }) => (thunder > NEAR ? 0 : thunder), rest: 1 },
  wind: {
    kind: 'loop',
    source: '/sounds/wind.wav',
    volume: ({ speed, rush, gust }) => 0.62 * upTo(speed, 45) ** 2 * (1 + rush * (0.1 + 0.4 * gust)),
    pitch: ({ speed, rush, gust }) => 0.8 + 0.3 * upTo(speed, 50) + 0.12 * rush * gust,
  },
  // Felt in the chest more than heard: the air and the road shaking the whole car.
  rumble: {
    kind: 'loop',
    source: '/sounds/road.wav',
    volume: ({ rush, gust }) => 0.9 * rush * (0.75 + 0.25 * gust),
    pitch: () => 0.6,
    lowPass: () => 180,
  },
  // Good brakes make no whistle: only a dull rub, and the tyres pressed harder on the road.
  brakes: {
    kind: 'loop',
    source: '/sounds/road.wav',
    volume: ({ braking, speed }) => 0.45 * braking * upTo(speed, 12),
    pitch: ({ speed }) => 1.2 + 0.4 * upTo(speed, 40),
    lowPass: () => 1400,
  },
  slide: {
    kind: 'loop',
    source: '/sounds/tyres-slide.wav',
    volume: (car) => (car.onGrass ? 0 : 0.6 * car.sliding * (1 - 0.7 * car.locked) * squeal(car)),
    pitch: ({ sliding }) => 0.9 + 0.12 * sliding,
    lowPass: () => 5000,
  },
  lock: {
    kind: 'loop',
    source: '/sounds/tyres-lock.wav',
    volume: (car) => (car.onGrass ? 0 : 0.6 * car.locked * squeal(car)),
    pitch: ({ speed }) => 0.88 + 0.14 * upTo(speed, 30),
    lowPass: () => 5000,
  },
  ground: {
    kind: 'loop',
    source: '/sounds/ground.wav',
    volume: (car) => (car.onGrass ? SOILS[car.soil].sound.volume : SOILS.gravel.sound.volume * car.dirt ** 1.5) * upTo(car.speed, 12) * hush(car),
    pitch: (car) => SOILS[groundOf(car)].sound.pitch * (0.75 + 0.4 * upTo(car.speed, 30)),
    lowPass: (car) => SOILS[groundOf(car)].sound.lowPass,
  },
  rail: {
    kind: 'loop',
    source: '/sounds/rail-scrape.wav',
    volume: ({ railScrape }) => 1.5 * railScrape,
    pitch: ({ speed }) => 0.8 + 0.35 * upTo(speed, 35),
  },
  floor: {
    kind: 'loop',
    source: '/sounds/floor-scrape.wav',
    volume: ({ floorScrape, onGrass }) => (onGrass ? 0.5 : 1.2) * floorScrape,
    pitch: ({ speed }) => 0.85 + 0.3 * upTo(speed, 35),
  },
  // A wheel that falls into a pothole.
  pothole: {
    kind: 'hit',
    source: '/sounds/impact.wav',
    volume: ({ jolt, speed }) => (jolt > 0.5 && speed > 4 ? 0.5 * upTo(jolt, 1.2) * upTo(speed, 18) : 0),
    rest: 0.12,
    pitch: 0.5,
    lowPass: 260,
  },
  // Rough asphalt: the bands come and go under the car.
  coating: {
    kind: 'loop',
    source: '/sounds/road.wav',
    volume: (car) => 0.55 * car.coating * upTo(car.speed, 22) * hush(car),
    pitch: ({ speed }) => 1.5 + 0.5 * upTo(speed, 40),
    lowPass: () => 5000,
  },
  // A tyre rubbing on the concrete of a gutter.
  gutter: {
    kind: 'loop',
    source: '/sounds/ground.wav',
    volume: (car) => 0.55 * car.gutter * upTo(car.speed, 14) * hush(car),
    pitch: ({ speed }) => 1.3 + 0.5 * upTo(speed, 30),
    lowPass: () => 2600,
  },
  // Grooves cut in the road: the faster the car, the higher the note.
  melody: {
    kind: 'loop',
    source: '/sounds/grooves.wav',
    volume: (car) => (car.isSinging ? 0.8 * upTo(car.speed, 8) * hush(car) : 0),
    pitch: ({ tone }) => tone / GROOVES_HERTZ,
  },
  // A branch or a stone under a wheel.
  crack: {
    kind: 'hit',
    source: '/sounds/impact.wav',
    volume: ({ crack, speed }) => (crack && speed > 1 ? crack * (0.15 + 0.4 * upTo(speed, 20)) : 0),
    rest: 0.05,
    pitch: 1.15,
    lowPass: 850,
  },
  // A cone or a barricade sent flying.
  plastic: {
    kind: 'hit',
    source: '/sounds/impact.wav',
    volume: ({ plastic, speed }) => (plastic && speed > 1 ? 0.2 + 0.4 * plastic * upTo(speed, 20) : 0),
    rest: 0.05,
    pitch: 1.9,
    lowPass: 3200,
  },
  // The joints of a bridge and the lids of the sewers.
  clank: {
    kind: 'hit',
    source: '/sounds/impact.wav',
    volume: ({ clank, speed }) => (clank && speed > 2 ? clank * (0.1 + 0.35 * upTo(speed, 20)) : 0),
    rest: 0.03,
    pitch: 1.5,
    lowPass: 1900,
  },
  // Thick paint across the lane: the front wheels, then the rear ones.
  strip: {
    kind: 'hit',
    source: '/sounds/impact.wav',
    volume: ({ strip, speed }) => (strip && speed > 2 ? strip * (0.15 + 0.4 * upTo(speed, 20)) : 0),
    rest: 0.03,
    pitch: 0.8,
    lowPass: 420,
  },
  impact: {
    kind: 'hit',
    source: '/sounds/impact.wav',
    volume: ({ impact }) => (impact > 1.5 ? 0.15 + 0.6 * upTo(impact, 15) : 0),
    rest: 0.25,
  },
}
