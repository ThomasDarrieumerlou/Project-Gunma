import { expect, it, vi } from 'vitest'
import { LivePlayer } from './LivePlayer'
import type { PlayerEvents } from './player'
import { Radio, type RadioState } from './Radio'
import { stations, type Station } from './stations'

const station = (id: string): Station => ({ id, name: id, genre: '', source: { type: 'youtube', playlist: id, shuffle: false } })

function setUp() {
  let state!: RadioState
  const players: { id: string; events: PlayerEvents; play: () => void; pause: () => void; next: () => void; setVolume: () => void; dispose: () => void }[] = []
  const radio = new Radio([station('a'), station('b')], {} as HTMLElement, (next) => (state = next), 0.5, ({ id }, _, events) => {
    const player = { id, events, play: vi.fn(), pause: vi.fn(), next: vi.fn(), setVolume: vi.fn(), dispose: vi.fn() }
    players.push(player)
    return player
  })
  return { radio, players, state: () => state }
}

it('gives every station its own id', () => {
  expect(new Set(stations.map(({ id }) => id)).size).toBe(stations.length)
})

it('goes round the dial, off included, with one player at a time', () => {
  const { radio, players, state } = setUp()
  const heard = Array.from({ length: 4 }, () => {
    radio.nextStation()
    return state().station?.id ?? null
  })
  expect(heard).toEqual(['a', 'b', null, 'a'])
  expect(players[0]!.dispose).toHaveBeenCalled()
  expect(players[1]!.dispose).toHaveBeenCalled()
  expect(players[2]!.setVolume).toHaveBeenCalledWith(0.5)
})

it('ignores a station left behind', () => {
  const { radio, players, state } = setUp()
  radio.tune('a')
  radio.tune('b')
  players[0]!.events.onTitle('old')
  players[1]!.events.onTitle('new')
  expect(state().title).toBe('new')
})

it('stays silent when tuned during a pause, then plays', () => {
  const { radio, players } = setUp()
  radio.setPaused(true)
  radio.tune('a')
  expect(players[0]!.play).not.toHaveBeenCalled()
  radio.setPaused(false)
  expect(players[0]!.play).toHaveBeenCalled()
})

it('leaves a live station during a pause, and joins it again after', () => {
  const audio = { play: vi.fn(() => Promise.resolve()), pause: vi.fn(), load: vi.fn(), removeAttribute: vi.fn(() => (audio.src = '')), src: '', onplaying: () => {}, onerror: () => {} }
  vi.stubGlobal('Audio', function () { return audio })
  const onStatus = vi.fn()
  const player = new LivePlayer('https://radio.test/live', { onStatus, onTitle: vi.fn() })
  player.play()
  audio.onplaying()
  player.pause()
  expect(audio.src).toBe('')
  audio.onerror() // closing the stream is not a failure
  player.play()
  expect(audio.src).toBe('https://radio.test/live')
  audio.onerror()
  expect(onStatus.mock.calls.flat()).toEqual(['loading', 'playing', 'paused', 'loading', 'error'])
  vi.unstubAllGlobals()
})
