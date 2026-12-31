// What the games of two players tell each other besides where the cars are. Whatever comes from another player is checked here.
import { Box3, Vector3 } from 'three'
import type { Blow } from '../car'

/** In the order of the keys 1 to 4. */
export const words = { go: 'On y va ?', follow: 'Suivez-moi !', wait: 'Attendez-moi !', nice: 'Bien joué !' } as const
export type WordId = keyof typeof words
export const wordIds = Object.keys(words) as WordId[]

export const MOST_BLOWS = 200 // in one note: whoever comes later does not see older dents
const NUMBERS = 10 // of a blow
const FURTHEST = 50 // metres, or m/s

export type Note =
  /** Asks for the dents this car already has. */
  | { kind: 'hello' }
  | { kind: 'say'; word: WordId }
  /** Hits since the last repair. `from`: how many came before these. */
  | { kind: 'blows'; repairs: number; from: number; blows: number[][] }

const short = (value: number) => Math.round(value * 1000) / 1000

export function writeBlows(repairs: number, blows: readonly Blow[], since = 0): Note {
  const from = Math.max(since, blows.length - MOST_BLOWS)
  return { kind: 'blows', repairs, from, blows: blows.slice(from).map(({ box, push, speed }) => [...box.min, ...box.max, ...push, speed].map(short)) }
}

export const readBlow = ([ax, ay, az, bx, by, bz, px, py, pz, speed]: number[]): Blow => ({
  box: new Box3(new Vector3(ax, ay, az), new Vector3(bx, by, bz)),
  push: new Vector3(px, py, pz).normalize(),
  speed: Math.max(0, speed!),
})

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0
const isBlow = (sent: unknown): sent is number[] => Array.isArray(sent) && sent.length === NUMBERS && sent.every((value) => Number.isFinite(value) && Math.abs(value) <= FURTHEST)

export function readNote(sent: unknown): Note | null {
  if (typeof sent !== 'object' || sent === null) return null
  const { kind, word, repairs, from, blows } = sent as Record<string, unknown>
  if (kind === 'hello') return { kind }
  if (kind === 'say' && typeof word === 'string' && Object.hasOwn(words, word)) return { kind, word: word as WordId }
  if (kind === 'blows' && isCount(repairs) && isCount(from) && Array.isArray(blows) && blows.length <= MOST_BLOWS && blows.every(isBlow)) return { kind, repairs, from, blows }
  return null
}
