import type { Race } from '../race'
import type { Company, Racer } from './Company'
import type { OtherReading } from './Convoy'

const POSTS = 1000 // along the stage: where the time of each one is taken, every few metres
const SLOT = 9 // metres between two cars of the grid

export interface Standing extends Racer {
  /** From 1. Null for who gave up. */
  place: number | null
  /** Seconds behind the first. Null for the first, and before it means something. */
  gap: number | null
  isAway: boolean
}

export interface ContestReading {
  /** Seconds before the start, negative after it. Null while some are still on their way. */
  countdown: number | null
  /** Names of those. */
  waiting: string[]
  /** The first one first. */
  standing: Standing[]
}

/** When each car passed each post of the stage. */
export class Posts {
  private readonly times = new Map<string, number[]>()

  /** `progress`: 0 to 1. `time`: seconds. */
  pass(id: string, progress: number, time: number): void {
    const times = this.times.get(id) ?? []
    this.times.set(id, times)
    for (let post = Math.floor(progress * POSTS); times.length <= post;) times.push(time)
  }

  /** How far a car ever got, 0 to 1. */
  reach(id: string): number {
    return ((this.times.get(id)?.length ?? 1) - 1) / POSTS
  }

  /** Seconds between both cars, at the last post passed by the one behind. Null when one never started. */
  gap(first: string, behind: string): number | null {
    const [a, b] = [this.times.get(first), this.times.get(behind)]
    if (!a || !b) return null
    const post = Math.min(a.length, b.length) - 1
    return Math.max(0, b[post]! - a[post]!)
  }
}

const RANK = { finished: 0, racing: 1, out: 2 } as const

/** Those who arrived by their time, then those on the road by how far they are, then those who gave up. */
export function rank(racers: readonly Racer[], posts: Posts, progressOf: (id: string) => number): Omit<Standing, 'isAway'>[] {
  const sorted = [...racers].sort((a, b) =>
    RANK[a.state] - RANK[b.state] || (a.state === 'finished' ? a.time! - b.time! : progressOf(b.id) - progressOf(a.id)))
  const first = sorted[0]
  return sorted.map((racer, i) => {
    const { id, state, time } = racer
    if (state === 'out') return { ...racer, place: null, gap: null }
    const gap = !i ? null : state === 'finished' ? (time! - first!.time!) / 1000 : posts.gap(first!.id, id)
    return { ...racer, place: i + 1, gap }
  })
}

/** What a race needs to be run by several: a common start, a common clock, and who is where. */
export class Contest {
  private launch = -1
  private startAt: number | null = null
  private isTold = false
  private posts = new Posts()

  constructor(
    private readonly company: Company,
    private readonly race: Race,
    /** Puts the car on the grid, this many metres beyond the line. `isNew`: for another race. */
    private readonly place: (ahead: number, isNew: boolean) => void,
  ) {}

  /** Once per frame, before the steps. */
  prepare(): void {
    const { company, race } = this
    if (company.launch !== this.launch) {
      this.launch = company.launch
      this.startAt = null
      this.isTold = false
      this.posts = new Posts()
      this.place(0, true)
      company.lineUp()
    }
    const { start } = company
    if (!start || start.at === this.startAt || race.phase !== 'ready') return
    this.startAt = start.at
    const rank = start.grid.indexOf(company.id)
    this.place(rank < 0 ? 0 : (start.grid.length - 1 - rank) * SLOT, false)
  }

  /** Before each step. `now`: when it starts, in milliseconds on the clock of the room. However slow the computer, the time is the one of all. */
  step(now: number): void {
    const { race, startAt } = this
    if (startAt === null || race.phase === 'finished' || now < startAt) return
    if (race.phase === 'ready') race.go()
    race.time = (now - startAt) / 1000
  }

  /** After the steps. */
  follow(now: number, others: readonly OtherReading[]): void {
    const { company, race, startAt } = this
    if (startAt === null || now < startAt) return
    this.posts.pass(company.id, race.progress, race.time)
    for (const { id, progress, stamp } of others) if (stamp >= startAt) this.posts.pass(id, progress, (stamp - startAt) / 1000)
    if (race.phase !== 'finished' || this.isTold) return
    this.isTold = true
    company.finish(race.progress === 1 ? Math.round(race.time * 1000) : null)
  }

  read(now: number, others: readonly OtherReading[]): ContestReading {
    const { company, race, startAt, posts } = this
    const progressOf = (id: string) => (id === company.id ? race.progress : (others.find((other) => other.id === id)?.progress ?? posts.reach(id)))
    const isOn = startAt !== null && now >= startAt
    return {
      countdown: startAt === null ? null : (startAt - now) / 1000,
      waiting: company.waiting,
      standing: rank(company.racers, posts, isOn ? progressOf : (id) => -(company.start?.grid.indexOf(id) ?? 0)).map((standing) => ({
        ...standing,
        gap: isOn ? standing.gap : null,
        isAway: standing.state === 'racing' && !!others.find(({ id }) => id === standing.id)?.isAway,
      })),
    }
  }
}
