import { expect, test, vi } from 'vitest'
import type { Race, RacePhase } from '../race'
import type { Company, Racer } from './Company'
import { Contest, Posts, rank } from './Contest'
import type { OtherReading } from './Convoy'

const racer = (id: string, state: Racer['state'] = 'racing', time: number | null = null): Racer => ({ id, name: id, color: 0, isMe: id === 'me', state, time })

test('those who arrived come first, by their time, then the others by how far they are', () => {
  const posts = new Posts()
  for (let time = 0; time <= 100; time++) {
    posts.pass('fast', time / 100, time)
    posts.pass('slow', time / 125, time)
  }
  const progress: Record<string, number> = { fast: 1, slow: 0.8, gone: 0.9, late: 1 }
  const rows = rank([racer('gone', 'out'), racer('slow'), racer('late', 'finished', 101_000), racer('fast', 'finished', 100_000)], posts, (id) => progress[id]!)
  expect(rows.map(({ id, place }) => [id, place])).toEqual([['fast', 1], ['late', 2], ['slow', 3], ['gone', null]])
  expect(rows.map(({ gap }) => gap)).toEqual([null, 1, expect.closeTo(20, 0), null]) // the first was there twenty seconds earlier
})

test('the start is held until the common moment, and the time is the one of the room even on a slow computer', () => {
  const race = { phase: 'ready' as RacePhase, time: 0, progress: 0, go() { this.phase = 'racing' } }
  const company = { id: 'me', launch: 1, start: null as Company['start'], racers: [racer('max'), racer('me')], waiting: [], lineUp: vi.fn(), finish: vi.fn() }
  const place = vi.fn()
  const contest = new Contest(company as unknown as Company, race as unknown as Race, place)
  const max = { id: 'max', progress: 0.5, stamp: 0 } as OtherReading
  contest.prepare()
  contest.prepare()
  expect(place.mock.calls).toEqual([[0, true]])
  expect(company.lineUp).toHaveBeenCalledTimes(1)
  company.start = { at: 10_000, grid: ['max', 'me'] }
  contest.prepare()
  expect(place).toHaveBeenLastCalledWith(0, false) // at the back
  contest.step(9_999)
  expect(race.phase).toBe('ready')
  expect(contest.read(9_000, [])).toMatchObject({ countdown: 1, standing: [{ id: 'max' }, { id: 'me' }] })
  contest.step(10_008)
  expect(race.phase).toBe('racing')
  contest.follow(10_016, [max]) // from before the start: not a time
  race.progress = 0.4
  contest.step(40_000) // one picture in thirty seconds
  expect(race.time).toBe(30)
  contest.follow(40_000, [{ ...max, stamp: 39_000 }])
  expect(contest.read(40_000, [{ ...max, stamp: 39_000 }]).standing.map(({ id, gap }) => [id, gap])).toEqual([['max', null], ['me', expect.closeTo(1, 5)]])
  expect(company.finish).not.toHaveBeenCalled()
  Object.assign(race, { progress: 1, phase: 'finished', time: 61.2345 })
  contest.follow(71_240, [])
  contest.follow(71_260, [])
  expect(company.finish.mock.calls).toEqual([[61_235]])
  company.launch = 2
  company.start = null
  contest.prepare()
  expect(place).toHaveBeenLastCalledWith(0, true)
  expect(company.lineUp).toHaveBeenCalledTimes(2)
  expect(contest.read(80_000, []).countdown).toBeNull()
})
