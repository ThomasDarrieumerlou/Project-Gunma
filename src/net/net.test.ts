import { expect, test } from 'vitest'
import { createCode, readCode } from './Link'
import { Probe } from './Probe'

test('a code survives being typed by hand, and nothing else passes for one', () => {
  const code = createCode()
  expect(readCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `)).toBe(code)
  for (const wrong of ['', 'ABC', 'ABCDEFG', 'ABCDE0', '<b>ABC']) expect(readCode(wrong)).toBeNull()
})

test('the probe tells the delay, and the share of messages that never came back', () => {
  let now = 0
  let count = 0
  const there = new Probe((data) => here.receive(data, now))
  const here: Probe = new Probe((data) => {
    if (count++ % 4 === 0) return // one out of four is lost on its way
    now += 30
    there.receive(data, now)
    now -= 30
  })
  for (; now < 10_000; now += 50) here.ask(now)
  expect(here.reading).toMatchObject({ sent: 200, usual: 30 })
  expect(here.reading!.lost).toBeCloseTo(0.25, 1)
  here.receive(new ArrayBuffer(3), now) // not ours
})
