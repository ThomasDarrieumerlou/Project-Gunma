import type { Companion, Company, CompanyListener, Racer, SharedWorld } from '../game/others/Company'
import { PROTOCOL, readCard, type Card, type Look, type Rules } from './card'
import { Link, type LinkError, type LinkEvents } from './Link'
import { Probe } from './Probe'

const BEAT = 1000 // milliseconds between two questions to each player
const AWAY = 3 // questions in a row without an answer
const COUNTDOWN = 5000 // milliseconds from the moment everybody is on the grid
const PATIENCE = 60_000 // milliseconds on the grid before starting without those who still load
const NOBODY = 20 // seconds of looking for a room before saying it may not exist

export type Notice = LinkError | 'nobody' | 'outdated'

export interface Player {
  id: string
  name: string
  look: Look
  isReady: boolean
  isHost: boolean
  isMe: boolean
  isDriving: boolean
  /** Of the race of this launch: arrived, or gave up. */
  isDone: boolean
  /** Does not answer any more. */
  isAway: boolean
  /** Milliseconds there and back. Null for oneself, or before the first answer. */
  delay: number | null
}

/** What the interface shows. */
export interface LobbyView {
  code: string
  /** False while the room typed by the player has not answered. */
  isOpen: boolean
  isHost: boolean
  /** The host first, then in the order they came. */
  players: Player[]
  /** Null until the room answers. */
  rules: Rules | null
  /** How many games were started. */
  launch: number
  /** A race whose start is not given yet: still time to join. */
  isGathering: boolean
  notice: Notice | null
}

interface Other {
  probe: Probe
  card: Card | 'outdated' | null
}

/** All that a lobby asks of a connection. */
export type Wire = Pick<Link, 'send' | 'tell' | 'note' | 'leave' | 'whoAmI'>

/** Friends around a code. No one is in charge of the list: each player tells their own card, and all come to the same one. */
export class Lobby implements Company {
  companions: Companion[] = []
  isLead = false
  world: SharedWorld | null = null
  slot = 0
  racers: Racer[] = []
  waiting: string[] = []
  id = ''
  private listener: CompanyListener | null = null
  /** When this player got to the grid. */
  private linedAt = 0
  /** The race `racers` are of. */
  private raceOf = 0
  private readonly others = new Map<string, Other>()
  private readonly link: Wire
  private readonly timer: ReturnType<typeof setInterval>
  private me: Omit<Card, 'clock'>
  /** When the room was made, on the clock of this computer. */
  private epoch = performance.now()
  private notice: Notice | null = null
  private beats = 0
  private isClosed = false

  /** `rules`: of the one who makes the room. Null to join one. */
  constructor(
    readonly code: string,
    { name, look }: Pick<Card, 'name' | 'look'>,
    rules: Rules | null,
    private readonly onChange: (view: LobbyView) => void,
    connect: (code: string, events: LinkEvents) => Wire = (...how) => new Link(...how),
  ) {
    this.me = { protocol: PROTOCOL, name, look, isReady: false, since: rules && 0, isDriving: false, launch: 0, line: 0, start: null, result: null, world: null, rules }
    this.link = connect(code, {
      join: (peer) => {
        this.otherOf(peer)
        this.tell(peer)
        this.notice = null
        this.show()
      },
      leave: (peer) => {
        this.others.delete(peer)
        this.show()
      },
      card: (peer, sent) => this.receive(peer, sent),
      data: (peer, data) => {
        this.others.get(peer)?.probe.receive(data, performance.now())
        this.listener?.data(peer, data)
      },
      note: (peer, note) => this.listener?.note(peer, note),
      error: (kind) => {
        // The relays are many, and one that fails changes nothing once somebody is there.
        if (this.others.size && kind !== 'blocked') return
        this.notice = kind
        this.show()
      },
    })
    void this.link.whoAmI().then((id) => {
      this.id = id
      this.show()
    })
    this.timer = setInterval(() => this.beat(), BEAT)
    this.show()
  }

  /** Name, colours or being ready. */
  change(change: Partial<Pick<Card, 'name' | 'look' | 'isReady'>>): void {
    this.me = { ...this.me, ...change }
    this.tell()
    this.show()
  }

  /** Only the host can. Everybody has to be ready again. */
  setRules(rules: Rules): void {
    if (this.hostId !== this.id) return
    this.me = { ...this.me, rules, isReady: false }
    this.tell()
    this.show()
  }

  get launch(): number {
    return this.me.launch
  }

  get start(): Card['start'] {
    return this.cards.find(([, { start }]) => start?.launch === this.me.launch)?.[1].start ?? null
  }

  /** Everybody who is ready leaves with the host. */
  begin(): void {
    if (this.hostId !== this.id) return
    this.me = { ...this.me, launch: this.me.launch + 1, isReady: true }
    this.tell()
    this.show()
  }

  setDriving(isDriving: boolean): void {
    if (!isDriving) this.finish(null) // whoever leaves gives up
    this.me = { ...this.me, isDriving, isReady: false, line: 0, world: null }
    this.tell()
    this.show()
  }

  lineUp(): void {
    this.linedAt = performance.now()
    this.me = { ...this.me, line: this.me.launch }
    this.tell()
    this.show()
    this.giveStart()
  }

  finish(time: number | null): void {
    const { line, launch, result } = this.me
    if (line !== launch || !this.start || result?.launch === launch) return
    this.me = { ...this.me, result: { launch, time } }
    this.tell()
    this.show()
  }

  now(): number {
    return performance.now() - this.epoch
  }

  tellWorld(world: SharedWorld): void {
    this.me = { ...this.me, world: { ...world, at: Math.round(world.at), launch: this.me.launch } }
    this.tell()
  }

  send(data: ArrayBuffer): void {
    this.link.send(data)
  }

  note(note: object, to?: string): void {
    this.link.note(note, to)
  }

  listen(listener: typeof this.listener): void {
    this.listener = listener
  }

  async leave(): Promise<void> {
    this.isClosed = true
    clearInterval(this.timer)
    await this.link.leave()
  }

  private tell(to?: string): void {
    this.link.tell({ ...this.me, clock: Math.max(0, Math.round(this.now())) } satisfies Card, to)
  }

  private otherOf(peer: string): Other {
    const known = this.others.get(peer)
    if (known) return known
    const other: Other = { probe: new Probe((data) => this.link.send(data, peer)), card: null }
    this.others.set(peer, other)
    return other
  }

  private receive(peer: string, sent: unknown): void {
    const card = readCard(sent)
    if (!card) return
    this.otherOf(peer).card = card
    if (card !== 'outdated') this.follow(card)
    this.show()
    this.giveStart()
  }

  /** Takes a place after those who were there, and the rules of the host. */
  private follow(card: Card): void {
    const before = JSON.stringify(this.me)
    if (this.me.since === null && card.since !== null) {
      this.epoch = performance.now() - card.clock
      this.me = { ...this.me, since: Math.max(1, card.clock) }
    }
    const host = this.cards.find(([id]) => id === this.hostId)?.[1]
    if (host?.rules && host !== this.me && JSON.stringify(host.rules) !== JSON.stringify(this.me.rules)) this.me = { ...this.me, rules: host.rules, isReady: false }
    if (host && host.launch > this.me.launch) this.me = { ...this.me, launch: host.launch }
    // Kept even if whoever gave it leaves.
    const { start } = this
    if (start && this.me.start?.launch !== start.launch) this.me = { ...this.me, start }
    if (JSON.stringify(this.me) !== before) this.tell()
  }

  /** Whoever leads starts the race, once all are on the grid. */
  private giveStart(): void {
    const { launch, line, rules } = this.me
    if (rules?.mode !== 'race' || !launch || line !== launch || !this.isLead || this.start) return
    if (this.waiting.length && performance.now() - this.linedAt < PATIENCE) return
    const grid = this.cards.filter(([, card]) => card.isDriving && card.line === launch).map(([id]) => id)
    // Not always the same in front.
    const first = (launch - 1) % grid.length
    this.me = { ...this.me, start: { launch, at: Math.round(this.now()) + COUNTDOWN, grid: [...grid.slice(first), ...grid.slice(0, first)] } }
    this.tell()
    this.show()
  }

  /** Who runs, who arrived and who is still expected. Those who left stay in the list. */
  private watchRace(cards: [id: string, card: Omit<Card, 'clock'>][]): void {
    const { me: { launch, rules }, start } = this
    const isRunning = ({ isDriving, line }: Omit<Card, 'clock'>) => isDriving && line === launch
    this.waiting = rules?.mode === 'race' && !start ? cards.filter(([, card]) => card.line !== launch && (card.isDriving || card.isReady)).map(([, { name }]) => name) : []
    if (this.raceOf !== launch) this.racers = []
    this.raceOf = launch
    if (!start) return
    const known = new Map(this.racers.map((racer) => [racer.id, racer]))
    const ids = new Set([...start.grid, ...known.keys(), ...cards.filter(([, card]) => isRunning(card)).map(([id]) => id)])
    this.racers = [...ids].flatMap((id) => {
      const [card, old] = [cards.find(([other]) => other === id)?.[1], known.get(id)]
      if (!card) return old ? [old.state === 'racing' ? { ...old, state: 'out' } : old] : []
      const result = card.result?.launch === launch ? card.result : null
      const state = result ? (result.time === null ? 'out' : 'finished') : isRunning(card) ? 'racing' : 'out'
      return [{ id, name: card.name, color: card.look.paint, isMe: id === this.id, state, time: result?.time ?? null }]
    })
  }

  /** Of everybody who can play, oneself included, in the order they came. */
  private get cards(): [id: string, card: Omit<Card, 'clock'>][] {
    const all: [string, Omit<Card, 'clock'>][] = [[this.id, this.me]]
    for (const [id, { card }] of this.others) if (card && card !== 'outdated') all.push([id, card])
    // Two who came at the very same time: their ids decide, the same way for all.
    return all.sort(([idA, a], [idB, b]) => ((a.since ?? 1e99) - (b.since ?? 1e99)) || (idA < idB ? -1 : 1))
  }

  private get hostId(): string {
    return this.cards[0]![0]
  }

  private beat(): void {
    const now = performance.now()
    for (const { probe } of this.others.values()) probe.ask(now)
    if (++this.beats === NOBODY && this.me.since === null && !this.others.size) this.notice ??= 'nobody'
    this.show()
    this.giveStart()
  }

  private show(): void {
    if (this.isClosed) return
    const { cards, id: mine, me, code } = this
    const { hostId } = this
    const isOpen = me.since !== null
    this.slot = Math.max(0, cards.findIndex(([id]) => id === mine))
    // The weather is the one of whoever drives and came first, wherever the host is.
    const drivers = cards.filter(([, { isDriving }]) => isDriving)
    this.isLead = drivers[0]?.[0] === mine
    this.world = drivers.find(([id, { world }]) => id !== mine && world?.launch === me.launch)?.[1].world ?? null
    this.watchRace(cards)
    const known = new Map(this.companions.map((companion) => [companion.id, companion]))
    this.companions = drivers.filter(([id]) => id !== mine).map(([id, { name, look }]) => {
      const old = known.get(id) // the same object while nothing changes: nobody has to paint the car again
      return old && old.name === name && JSON.stringify(old.look) === JSON.stringify(look) ? old : { id, name, look }
    })
    this.onChange({
      code,
      isOpen,
      isHost: isOpen && hostId === mine,
      rules: me.rules,
      launch: me.launch,
      isGathering: me.rules?.mode === 'race' && drivers.length > 0 && !this.start,
      notice: [...this.others.values()].some(({ card }) => card === 'outdated') ? 'outdated' : this.notice,
      players: cards.map(([id, { name, look, isReady, isDriving, result }]) => {
        const probe = this.others.get(id)?.probe
        return { id, name, look, isReady, isHost: isOpen && id === hostId, isMe: id === mine, isDriving, isDone: me.launch > 0 && result?.launch === me.launch, isAway: (probe?.missed ?? 0) >= AWAY, delay: probe?.reading?.usual ?? null }
      }),
    })
  }
}
