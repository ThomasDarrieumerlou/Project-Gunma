import { expect, test, vi } from 'vitest'
import { feel, mergeControls } from '../game/controls'
import type { Car } from '../game/car'
import { nextBox } from './focus'
import { BUTTONS, familyOf, readControls } from './layout'
import { PadReader, type PadMap } from './PadReader'

/** A gamepad with some buttons down, from 0 to 1, and its left stick. */
function padWith(down: Partial<Record<keyof typeof BUTTONS, number>> = {}, axes = [0, 0, 0, 0]) {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }))
  for (const [name, value] of Object.entries(down)) buttons[BUTTONS[name as keyof typeof BUTTONS]] = { pressed: value > 0.1, touched: true, value }
  return { axes, buttons, vibrationActuator: { playEffect: vi.fn(() => Promise.resolve('complete')) } } as unknown as Gamepad
}

function reader(mode: PadReader['mode'], map: PadMap | null = null) {
  const log: string[] = []
  let current = padWith()
  let hasFocus = true
  const pad = new PadReader(() => current, {
    press: (code) => log.push(code), move: (direction) => log.push(direction), back: () => log.push('back'), touched: () => {},
    activate: () => {
      if (hasFocus) log.push('activate')
      return hasFocus
    },
  })
  Object.assign(pad, { mode, map })
  const run = (next: Gamepad, seconds = 0.1) => {
    current = next
    for (let i = 0; i < Math.round(seconds * 60); i++) pad.update(1 / 60)
    return log.splice(0)
  }
  return { pad, run, unfocus: () => (hasFocus = false) }
}

test('triggers and stick are gradual, and rest at exactly 0', () => {
  expect(readControls(padWith({ rightTrigger: 0.03 }, [0.1, 0.1, 0, 0]))).toEqual({ throttle: 0, brake: 0, steer: 0, handbrake: false })
  const half = readControls(padWith({ rightTrigger: 0.5, down: 1 }, [-0.5, 0, 0, 0]))
  expect(half.throttle).toBeCloseTo(0.48, 1)
  expect(half.steer).toBeGreaterThan(0.1) // to the left
  expect(half.steer).toBeLessThan(0.5)
  expect(half.handbrake).toBe(true)
  expect(readControls(padWith({ leftTrigger: 1 }, [1, 0, 0, 0]))).toMatchObject({ brake: 1, steer: -1 })
})

test('keyboard and gamepad drive together', () => {
  const still = { throttle: 0, brake: 0, steer: 0, handbrake: false }
  expect(mergeControls({ ...still, throttle: 1, steer: 1 }, { ...still, steer: -0.4 })).toEqual({ ...still, throttle: 1, steer: 1 })
  expect(mergeControls(still, { ...still, steer: -0.4, handbrake: true })).toEqual({ ...still, steer: -0.4, handbrake: true })
})

test('a button acts once per press, even held', () => {
  const { run } = reader('drive')
  expect(run(padWith({ up: 1 }), 1)).toEqual(['KeyC'])
  expect([run(padWith({ menu: 1 }), 1.5), run(padWith())]).toEqual([['Escape'], []])
})

test('nothing drives from a menu, where directions repeat', () => {
  const { pad, run } = reader('menu')
  expect(run(padWith({ rightTrigger: 1, padDown: 1 }), 0.2)).toEqual(['down'])
  expect(pad.read().throttle).toBe(0)
  expect(run(padWith({ padDown: 1 }), 0.6).length).toBeGreaterThan(1)
  expect(run(padWith({ down: 1 }))).toEqual(['activate'])
  expect(run(padWith({ right: 1 }))).toEqual(['back'])
})

test('on the map, the stick moves it and a press picks what is under the aim', () => {
  const map = { panBy: vi.fn(), zoomBy: vi.fn(), pick: vi.fn() }
  const { run, unfocus } = reader('menu', map)
  expect(run(padWith({ rightTrigger: 1 }, [1, 0, 0, 0]))).toEqual([])
  expect(map.panBy.mock.calls[0]![0]).toBeGreaterThan(5)
  expect(map.zoomBy.mock.calls[0]![0]).toBeGreaterThan(0)
  run(padWith())
  unfocus()
  run(padWith({ down: 1 }))
  expect(map.pick).toHaveBeenCalledOnce()
})

test('shakes with the road, not in vain nor when it is off', () => {
  let time = 0
  const current = padWith()
  const pad = new PadReader(() => current, { press() {}, move() {}, activate: () => true, back() {}, touched() {} }, () => time)
  const { playEffect } = current.vibrationActuator as unknown as { playEffect: ReturnType<typeof vi.fn> }
  const run = (strong: number) => {
    playEffect.mockClear()
    for (let i = 0; i < 60; i++) {
      time += 1 / 60
      pad.rumble({ strong, weak: 0, brake: 0, lock: 0 })
    }
    return playEffect.mock.calls.length
  }
  expect(run(0)).toBe(0)
  expect(run(1)).toBeGreaterThan(5)
  expect(run(1)).toBeLessThan(20)
  pad.canRumble = false
  expect(run(1)).toBe(0)
})

test('a hit is felt more than a rough road, and a smooth one not at all', () => {
  const car = (more: object) => ({ speed: 20, road: { onGrass: false }, roughness: 0, gutter: 0, tone: 0, coating: 0, readTyres: () => ({ slip: 0, slide: 0, isLocked: false }), readBraking: () => ({ pressure: 0, load: 0 }), ...more }) as unknown as Car
  const quiet = { impact: 0, scrape: 0, jolt: 0, strip: 0, clank: 0, crack: 0, plastic: 0 }
  expect(feel(car({}), quiet, 0)).toEqual({ strong: 0, weak: 0, brake: 0, lock: 0 })
  expect(feel(car({}), { ...quiet, impact: 12 }, 0).strong).toBe(1)
  expect(feel(car({ roughness: 1 }), quiet, 0).weak).toBeGreaterThan(0.1)
  expect(feel(car({}), { ...quiet, strip: 1 }, 0).weak).toBeGreaterThan(0.5)
})

test('the brakes push steadily, then beat when the wheels are about to lock', () => {
  const braking = (pressure: number, load: number) => feel({ speed: 25, road: { onGrass: false }, roughness: 0, gutter: 0, tone: 0, coating: 0, readTyres: () => ({ slide: 0 }), readBraking: () => ({ pressure, load }) } as unknown as Car, { impact: 0, scrape: 0, jolt: 0, strip: 0, clank: 0, crack: 0, plastic: 0 }, 0)
  expect(braking(0.2, 0.2)).toMatchObject({ brake: 0, lock: 0 })
  expect(braking(0.7, 0.7)).toMatchObject({ lock: 0 })
  expect(braking(0.7, 0.7).brake).toBeGreaterThan(0.1)
  expect(braking(1, 1.02).lock).toBe(1)

  const orders = (effects: string[], lock: number) => {
    let time = 0
    const current = padWith()
    Object.assign(current.vibrationActuator, { effects })
    const pad = new PadReader(() => current, { press() {}, move() {}, activate: () => true, back() {}, touched() {} }, () => time)
    for (let i = 0; i < 60; i++) {
      time += 1 / 60
      pad.rumble({ strong: 0, weak: 0, brake: 0.3, lock })
    }
    return (current.vibrationActuator.playEffect as unknown as ReturnType<typeof vi.fn>).mock.calls as [string, Record<string, number>][]
  }
  const triggers = orders(['dual-rumble', 'trigger-rumble'], 1)
  expect(triggers[0]![0]).toBe('trigger-rumble')
  expect(new Set(triggers.map(([, { leftTrigger }]) => leftTrigger))).toEqual(new Set([1, 0.3])) // beats
  expect(new Set(orders(['trigger-rumble'], 0).map(([, { leftTrigger }]) => leftTrigger))).toEqual(new Set([0.3])) // steady
  const [kind, handles] = orders(['dual-rumble'], 1)[0]!
  expect(kind).toBe('dual-rumble')
  expect(handles).not.toHaveProperty('leftTrigger')
  expect(handles.weakMagnitude).toBeGreaterThan(0.1)
})

test('the focus goes to what is straight ahead', () => {
  const box = (left: number, top: number, width = 100, height = 40) => ({ left, top, right: left + width, bottom: top + height })
  const boxes = [box(0, 0), box(120, 0), box(0, 60), box(120, 60), box(0, 300)]
  expect(nextBox(boxes[0]!, boxes, 'right')).toBe(1)
  expect(nextBox(boxes[1]!, boxes, 'down')).toBe(3)
  expect(nextBox(boxes[2]!, boxes, 'down')).toBe(4)
  expect(nextBox(boxes[0]!, boxes, 'up')).toBe(-1)
})

test('the buttons have the names of the gamepad in hand', () => {
  expect([familyOf('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), familyOf('Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)')]).toEqual(['playstation', 'xbox'])
})

test('the right stick turns the view, only while driving', () => {
  const { pad, run } = reader('drive')
  run(padWith({}, [0, 0, 1, 0.05]))
  expect(pad.readLook()).toEqual({ x: 1, y: 0 })
  run(padWith({}, [0, 0, 0, -0.5]))
  expect(pad.readLook().y).toBeLessThan(0)
  pad.mode = 'menu'
  expect(pad.readLook()).toEqual({ x: 0, y: 0 })
})
