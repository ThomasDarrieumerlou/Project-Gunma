import type { Look } from '../../net/card'
import type { WeatherId } from '../weather/settings'

/** The sky that all share, as it was at `at`. */
export interface SharedWorld {
  weather: WeatherId
  /** Asked for by a player, whatever the height and the season. */
  isPicked: boolean
  /** 0 to 24. */
  hour: number
  /** Midnight of the day, in milliseconds of universal time. */
  date: number
  /** Milliseconds on the clock of the room. */
  at: number
}

/** Somebody else on the road. */
export interface Companion {
  id: string
  name: string
  look: Look
}

/** The start of a race, the same for all. */
export interface RaceStart {
  /** Milliseconds on the clock of the room. */
  at: number
  /** Ids, from the front of the grid. */
  grid: string[]
}

export interface Racer {
  id: string
  name: string
  color: number
  isMe: boolean
  /** `out`: gave up, or left. */
  state: 'racing' | 'finished' | 'out'
  /** Milliseconds, once arrived. */
  time: number | null
}

export interface CompanyListener {
  /** Where a car is. */
  data(peer: string, data: ArrayBuffer): void
  /** It can be anything. */
  note(peer: string, note: unknown): void
}

/** The other players, as the game needs them. It does not know how they are reached. */
export interface Company {
  /** Of this player. */
  readonly id: string
  /** Games started so far in the room. */
  readonly launch: number
  /** Of the race of this launch. Null while some are on their way. */
  readonly start: RaceStart | null
  readonly racers: readonly Racer[]
  /** Names of those the start waits for. */
  readonly waiting: string[]
  /** Those who drive now. */
  readonly companions: readonly Companion[]
  /** Whether the weather and the hour of this player are the ones of all. */
  readonly isLead: boolean
  /** Of the one who leads. Null when it is this player, or before the first news. */
  readonly world: SharedWorld | null
  /** Rank of this player at the start, from 0. */
  readonly slot: number
  /** Milliseconds, the same for all to within the delay of the network. */
  now(): number
  tellWorld(world: SharedWorld): void
  /** To all, at once or never. */
  send(data: ArrayBuffer): void
  /** To one, or to all. Always gets there. */
  note(note: object, to?: string): void
  /** Ready on the grid, for this launch. */
  lineUp(): void
  /** Milliseconds, or null for who gives up. */
  finish(time: number | null): void
  /** One listener: the game on its way. */
  listen(listener: CompanyListener | null): void
}
