import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { SharedWorld } from '../game/others/Company'
import { stockSetup } from '../game/vehicles/setup'
import { lookOf, PROTOCOL, readCard, readName, type Rules } from './card'
import type { LinkEvents } from './Link'
import { Lobby, type LobbyView, type Wire } from './Lobby'

const RULES: Rules = { stage: 'haruna-yaseone', mode: 'free', weather: 'clear', month: 0, hour: 22, strain: 'light' }

const WORLD: SharedWorld = { weather: 'rain', isPicked: false, hour: 21.5, date: 1.7e12, at: 4000 }

/** A room without a network: everything gets there at once, for as long as the players are plugged. */
class FakeRoom {
  readonly peers = new Map<string, LinkEvents>()

  connect = (id: string) => (_code: string, events: LinkEvents): Wire => {
    const others = (to?: string) => (this.peers.has(id) ? [...this.peers].filter(([peer]) => peer !== id && (!to || to === peer)) : [])
    queueMicrotask(() => {
      for (const [peer, theirs] of [...this.peers]) {
        events.join(peer)
        theirs.join(id)
      }
      this.peers.set(id, events)
      for (const [peer] of this.peers) if (peer !== id) this.peers.get(peer)!.join(id) // now that both can answer
      for (const [peer] of others()) events.join(peer)
    })
    return {
      whoAmI: async () => id,
      send: (data, to) => others(to).forEach(([, theirs]) => theirs.data(id, data.slice(0))),
      tell: (card, to) => others(to).forEach(([, theirs]) => theirs.card!(id, JSON.parse(JSON.stringify(card)))),
      note: (note, to) => others(to).forEach(([, theirs]) => theirs.note?.(id, JSON.parse(JSON.stringify(note)))),
      leave: async () => this.unplug(id),
    }
  }

  unplug(id: string): void {
    this.peers.delete(id)
    for (const events of this.peers.values()) events.leave(id)
  }
}

let room: FakeRoom
const views = new Map<string, LobbyView>()
const lobbies: Lobby[] = []
async function enter(id: string, rules: Rules | null = null): Promise<Lobby> {
  const lobby = new Lobby('ABC234', { name: id, look: lookOf(stockSetup) }, rules, (view) => views.set(id, view), room.connect(id))
  lobbies.push(lobby)
  await vi.advanceTimersByTimeAsync(10)
  return lobby
}
const namesSeenBy = (id: string) => views.get(id)!.players.map(({ name, isHost }) => (isHost ? `${name}*` : name))

beforeEach(() => {
  vi.useFakeTimers()
  room = new FakeRoom()
  views.clear()
})
afterEach(() => {
  for (const lobby of lobbies.splice(0)) void lobby.leave()
  vi.useRealTimers()
})

test('four players see the same list, in the order they came', async () => {
  await enter('Zoe', RULES)
  for (const id of ['Max', 'Ana', 'Bob']) await enter(id)
  for (const id of ['Zoe', 'Max', 'Ana', 'Bob']) {
    expect(namesSeenBy(id)).toEqual(['Zoe*', 'Max', 'Ana', 'Bob'])
    expect(views.get(id)).toMatchObject({ isOpen: true, isHost: id === 'Zoe', rules: RULES, notice: null })
  }
})

test('only the host changes the game, and everybody has to be ready again', async () => {
  const [host, guest] = [await enter('Zoe', RULES), await enter('Max')]
  guest.change({ isReady: true })
  expect(views.get('Zoe')!.players[1]!.isReady).toBe(true)
  guest.setRules({ ...RULES, hour: 3 })
  expect(views.get('Zoe')!.rules!.hour).toBe(22)
  host.setRules({ ...RULES, hour: 12 })
  expect(views.get('Max')!.rules!.hour).toBe(12)
  for (const id of ['Zoe', 'Max']) expect(views.get(id)!.players.some(({ isReady }) => isReady)).toBe(false)
})

test('when the host leaves, the next one takes over with the same game', async () => {
  const host = await enter('Zoe', RULES)
  await enter('Max')
  await enter('Ana')
  host.setRules({ ...RULES, hour: 6 })
  await host.leave()
  for (const id of ['Max', 'Ana']) expect(namesSeenBy(id)).toEqual(['Max*', 'Ana'])
  expect(views.get('Ana')!.rules!.hour).toBe(6)
  lobbies[1]!.setRules({ ...RULES, hour: 9 })
  expect(views.get('Ana')!.rules!.hour).toBe(9)
  await enter('Bob')
  expect(namesSeenBy('Bob')).toEqual(['Max*', 'Ana', 'Bob'])
})

test('the sky is the one of whoever drives and came first, and is handed over', async () => {
  const [host, max, ana] = [await enter('Zoe', RULES), await enter('Max'), await enter('Ana')]
  max.change({ isReady: true })
  host.begin()
  expect(views.get('Ana')!.launch).toBe(1)
  expect(views.get('Max')!.players[1]!.isReady).toBe(true)
  for (const lobby of [host, max, ana]) lobby.setDriving(true)
  expect([host, max, ana].map(({ isLead }) => isLead)).toEqual([true, false, false])
  expect(ana.companions.map(({ name }) => name)).toEqual(['Zoe', 'Max'])
  host.tellWorld(WORLD)
  expect(ana.world).toMatchObject(WORLD)
  host.setDriving(false) // back to the station, still in the room
  expect([host, max, ana].map(({ isLead }) => isLead)).toEqual([false, true, false])
  max.tellWorld({ ...WORLD, weather: 'snow' })
  expect(ana.world!.weather).toBe('snow')
  host.setDriving(true) // on the road again: it takes the sky of the others before it leads
  expect(host).toMatchObject({ isLead: true, world: { weather: 'snow' } })
  expect(Math.abs(host.now() - ana.now())).toBeLessThan(5)
})

/** All of them on the grid of the next race. */
async function toGrid(...lobbies: Lobby[]) {
  lobbies[0]!.begin()
  for (const lobby of lobbies) lobby.setDriving(true)
}

test('a race starts for all at the same moment, once the last one is on the grid', async () => {
  const [host, max, ana] = [await enter('Zoe', { ...RULES, mode: 'race' }), await enter('Max'), await enter('Ana')]
  for (const lobby of [max, ana]) lobby.change({ isReady: true })
  host.begin()
  host.setDriving(true)
  host.lineUp()
  expect(host.start).toBeNull() // the others are still on their way
  expect(host.waiting).toEqual(['Max', 'Ana'])
  for (const lobby of [max, ana]) lobby.setDriving(true)
  max.lineUp()
  await vi.advanceTimersByTimeAsync(3000)
  expect(max.start).toBeNull()
  expect(max.waiting).toEqual(['Ana'])
  ana.lineUp()
  const { start } = host
  expect(start!.at - host.now()).toBeCloseTo(5000, -2)
  expect(start!.grid).toEqual(['Zoe', 'Max', 'Ana'])
  for (const lobby of [max, ana]) expect(lobby.start).toEqual(start)
  expect(ana.racers.map(({ name, state }) => `${name} ${state}`)).toEqual(['Zoe racing', 'Max racing', 'Ana racing'])
})

test('a race goes on without who leaves, and another one follows', async () => {
  const [host, max, ana] = [await enter('Zoe', { ...RULES, mode: 'race' }), await enter('Max'), await enter('Ana')]
  await toGrid(host, max, ana)
  for (const lobby of [host, max, ana]) lobby.lineUp()
  const { start } = ana
  max.finish(90_000)
  await host.leave() // it gave the start: the others keep it
  await vi.advanceTimersByTimeAsync(2000)
  for (const lobby of [max, ana]) {
    expect(lobby.start).toEqual(start)
    expect(lobby.racers.map(({ name, state, time }) => [name, state, time])).toEqual([['Zoe', 'out', null], ['Max', 'finished', 90_000], ['Ana', 'racing', null]])
  }
  ana.setDriving(false) // back to the station: gives up
  expect(max.racers[2]!.state).toBe('out')
  expect(views.get('Ana')!.players.map(({ name, isDone }) => [name, isDone])).toEqual([['Max', true], ['Ana', true]])
  max.setDriving(false) // the time stays once back in the room
  expect(ana.racers[1]).toMatchObject({ state: 'finished', time: 90_000 })
  await toGrid(max, ana)
  expect(ana.start).toBeNull()
  for (const lobby of [max, ana]) lobby.lineUp()
  expect(ana.start!.grid).toEqual(['Ana', 'Max']) // the front of the grid takes turns
  expect(ana.racers.map(({ state, time }) => [state, time])).toEqual([['racing', null], ['racing', null]])
})

test('nobody waits for ever for who does not get to the grid', async () => {
  const [host, max] = [await enter('Zoe', { ...RULES, mode: 'race' }), await enter('Max')]
  await toGrid(host, max)
  host.lineUp()
  await vi.advanceTimersByTimeAsync(55_000)
  expect(host.start).toBeNull()
  await vi.advanceTimersByTimeAsync(7000)
  expect(host.start!.grid).toEqual(['Zoe'])
  max.lineUp() // late, but in the race
  expect(host.racers.map(({ name, state }) => `${name} ${state}`)).toEqual(['Zoe racing', 'Max racing'])
})

test('somebody who stops answering is shown so, and a wrong code is told', async () => {
  await enter('Zoe', RULES)
  await enter('Max')
  room.peers.get('Max')!.data = () => {}
  await vi.advanceTimersByTimeAsync(6000)
  expect(views.get('Zoe')!.players[1]!.isAway).toBe(true)
  room = new FakeRoom()
  await enter('Ana')
  expect(views.get('Ana')).toMatchObject({ isOpen: false, isHost: false, notice: null })
  await vi.advanceTimersByTimeAsync(21_000)
  expect(views.get('Ana')!.notice).toBe('nobody')
})

test('nothing wrong gets in from another player', () => {
  const good = { protocol: PROTOCOL, name: 'Max', look: lookOf(stockSetup), isReady: false, since: 0, clock: 5, isDriving: true, launch: 2, line: 2, start: { launch: 2, at: 9000, grid: ['a', 'b'] }, result: { launch: 2, time: null }, world: { ...WORLD, launch: 2 }, rules: RULES }
  expect(readCard(good)).toEqual(good)
  expect(readCard({ ...good, protocol: 99, name: 3 })).toBe('outdated')
  for (const wrong of [null, 3, 'x', [], {}, { ...good, name: {} }, { ...good, since: -1 }, { ...good, clock: null }, { ...good, launch: 1.5 }, { ...good, isDriving: 'yes' }, { ...good, line: null }, { ...good, look: null }, { ...good, isReady: 1 }]) expect(readCard(wrong)).toBeNull()
  for (const rules of [{ ...RULES, weather: 'toString' }, { ...RULES, hour: 24 }, { ...RULES, stage: 'x'.repeat(99) }]) expect(readCard({ ...good, rules })).toMatchObject({ rules: null })
  for (const world of [{ ...WORLD, hour: 24 }, { ...WORLD, date: NaN }, { ...WORLD, weather: 'constructor' }]) expect(readCard({ ...good, world })).toMatchObject({ world: null })
  for (const start of [{ launch: 2, at: 5, grid: 'ab' }, { launch: 2, at: 5, grid: [3] }, { launch: 2, at: -1, grid: [] }]) expect(readCard({ ...good, start })).toMatchObject({ start: null })
  expect(readCard({ ...good, result: { launch: 2, time: 'x' } })).toMatchObject({ result: null })
  expect(readName('  A\u202e\n b ' + 'x'.repeat(40))).toBe('A b xxxxxxxxxxxx')
})
