// What a player tells the others about themself. Whatever comes from another player is checked here.
import type { RaceStart, SharedWorld } from '../game/others/Company'
import type { GameMode } from '../game/race'
import { strainLevels, type StrainId } from '../game/strain'
import { finishes, readSetup, type CarSetup } from '../game/vehicles/setup'
import { weatherSettings, type WeatherChoice } from '../game/weather/settings'

/** To raise when what is sent changes, or the maps: two versions cannot play together. */
export const PROTOCOL = 3
export const LONGEST_NAME = 16
const MOST_LAUNCHES = 1e6
const LONGEST_STAY = 1e10 // milliseconds, months

/** Of the game to come. The host picks them. */
export interface Rules {
  /** Id of a stage. */
  stage: string
  mode: GameMode
  weather: WeatherChoice
  /** 1 to 12, 0 is today. */
  month: number
  /** At the start, 0 to 23. */
  hour: number
  strain: StrainId
}

export type Look = Pick<CarSetup, 'paint' | 'finish' | 'lower'>

export interface Card {
  protocol: number
  name: string
  look: Look
  isReady: boolean
  /** When this player came, on the clock of the room: 0 made it. Null while nobody has answered. The first is the host. */
  since: number | null
  /** Milliseconds on the clock of the room, as the card leaves. */
  clock: number
  /** On the road now. */
  isDriving: boolean
  /** How many games the host has started. Whoever is ready follows. */
  launch: number
  /** The game this player waits for on the grid, or runs, by its number. */
  line: number
  /** Of a race, as this player knows it. What is about another `launch` is over. */
  start: (RaceStart & { launch: number }) | null
  /** `time`: milliseconds, or null for who gave up. */
  result: { launch: number; time: number | null } | null
  /** Weather and hour, from whoever leads. */
  world: (SharedWorld & { launch: number }) | null
  /** Those of the host, as this player knows them. Null before that. */
  rules: Rules | null
}

export const lookOf = ({ paint, finish, lower }: CarSetup): Look => ({ paint, finish, lower })

/** Without what cannot be seen, and short. */
export const readName = (typed: string): string => [...typed.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, LONGEST_NAME).join('').trim()

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isWithin = (value: unknown, most: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= most
const isIn = <Id extends string>(id: unknown, kinds: Record<Id, unknown>): id is Id => typeof id === 'string' && Object.hasOwn(kinds, id)

function readRules(sent: unknown): Rules | null {
  if (!isObject(sent)) return null
  const { stage, mode, weather, month, hour, strain } = sent
  if (typeof stage !== 'string' || stage.length > 40 || (mode !== 'race' && mode !== 'free')) return null
  if ((weather !== 'changing' && !isIn(weather, weatherSettings.kinds)) || !isWithin(month, 12) || !isWithin(hour, 23) || !isIn(strain, strainLevels)) return null
  return { stage, mode, weather, month, hour, strain }
}

function readStart(sent: unknown): Card['start'] {
  if (!isObject(sent)) return null
  const { launch, at, grid } = sent
  if (!isWithin(launch, MOST_LAUNCHES) || !isWithin(at, LONGEST_STAY) || !Array.isArray(grid) || grid.length > 8 || !grid.every((id) => typeof id === 'string' && id.length <= 64)) return null
  return { launch, at, grid }
}

function readResult(sent: unknown): Card['result'] {
  if (!isObject(sent)) return null
  const { launch, time } = sent
  return isWithin(launch, MOST_LAUNCHES) && (time === null || isWithin(time, LONGEST_STAY)) ? { launch, time } : null
}

function readWorld(sent: unknown): Card['world'] {
  if (!isObject(sent)) return null
  const { weather, isPicked, hour, date, at, launch } = sent
  if (!isIn(weather, weatherSettings.kinds) || typeof isPicked !== 'boolean' || typeof hour !== 'number' || !(hour >= 0 && hour < 24) || !isWithin(date, 1e13) || !isWithin(at, LONGEST_STAY) || !isWithin(launch, MOST_LAUNCHES)) return null
  return { weather, isPicked, hour, date, at, launch }
}

/** `outdated`: from another version of the game. Null: not a card. */
export function readCard(sent: unknown): Card | 'outdated' | null {
  if (!isObject(sent) || typeof sent.protocol !== 'number') return null
  if (sent.protocol !== PROTOCOL) return 'outdated'
  const { name, look, isReady, since, clock, isDriving, launch, line } = sent
  if (typeof name !== 'string' || typeof isReady !== 'boolean' || typeof isDriving !== 'boolean' || !isWithin(launch, MOST_LAUNCHES) || !isWithin(line, MOST_LAUNCHES) || (since !== null && !isWithin(since, LONGEST_STAY)) || !isWithin(clock, LONGEST_STAY)) return null
  if (!isObject(look) || !isIn(look.finish, finishes)) return null
  return { protocol: PROTOCOL, name: readName(name) || 'Pilote', look: lookOf(readSetup(look)), isReady, since, clock, isDriving, launch, line, start: readStart(sent.start), result: readResult(sent.result), world: readWorld(sent.world), rules: readRules(sent.rules) }
}
