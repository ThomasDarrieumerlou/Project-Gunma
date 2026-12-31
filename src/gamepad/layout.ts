import type { Controls } from '../game/car'
import type { Look } from '../game/controls'

/** Buttons of a gamepad, by their place on the standard layout of the browsers. */
export const BUTTONS = { down: 0, right: 1, left: 2, up: 3, leftBumper: 4, rightBumper: 5, leftTrigger: 6, rightTrigger: 7, view: 8, menu: 9, rightStick: 11, padUp: 12, padDown: 13, padLeft: 14, padRight: 15 } as const

export const padSettings = {
  /** Share of the way of a stick and of a trigger that does nothing: they never rest quite at 0. */
  stickRest: 0.12,
  triggerRest: 0.05,
  /** 1 turns as much as the stick is pushed. Above, small moves are finer. */
  curve: 1.5,
  /** Seconds before a direction repeats in the menus, then between two repeats. */
  repeat: [0.4, 0.13] as const,
  /** On the map: pixels per second, and zoom levels per second. */
  pan: 900,
  zoom: 2.5,
}

/** What each button does while driving: the same as this key. */
export const DRIVING: Partial<Record<number, string>> = {
  [BUTTONS.left]: 'KeyR',
  [BUTTONS.right]: 'KeyE',
  [BUTTONS.rightStick]: 'KeyX',
  [BUTTONS.up]: 'KeyC',
  [BUTTONS.leftBumper]: 'KeyT',
  [BUTTONS.rightBumper]: 'KeyN',
  [BUTTONS.view]: 'KeyM',
  [BUTTONS.menu]: 'Escape',
  [BUTTONS.padUp]: 'KeyH',
  [BUTTONS.padDown]: 'KeyP',
  [BUTTONS.padLeft]: 'KeyF',
  [BUTTONS.padRight]: 'KeyJ',
}

type Pad = Pick<Gamepad, 'axes' | 'buttons'>

/** A stick or a trigger without its rest, still from 0 to 1. */
const beyond = (value: number, rest: number) => Math.min(1, Math.max(0, Math.abs(value) - rest) / (1 - rest - 0.02)) // few of them reach 1
export const stick = (pad: Pad, axis: number) => Math.sign(pad.axes[axis] ?? 0) * beyond(pad.axes[axis] ?? 0, padSettings.stickRest)
export const trigger = (pad: Pad, button: number) => beyond(pad.buttons[button]?.value ?? 0, padSettings.triggerRest)

export function readControls(pad: Pad): Controls {
  const side = stick(pad, 0)
  return {
    throttle: trigger(pad, BUTTONS.rightTrigger),
    brake: trigger(pad, BUTTONS.leftTrigger),
    steer: side ? -Math.sign(side) * Math.abs(side) ** padSettings.curve : 0,
    handbrake: pad.buttons[BUTTONS.down]?.pressed ?? false,
  }
}

/** The right stick turns the view. */
export function readLook(pad: Pad): Look {
  const [x, y] = [stick(pad, 2), stick(pad, 3)]
  return { x: x * Math.abs(x), y: y * Math.abs(y) } // finer near the middle
}

export type PadFamily = 'xbox' | 'playstation'
/** Sony is 054c. */
export const familyOf = (id: string): PadFamily => (/054c|playstation|dualsense|dualshock/i.test(id) ? 'playstation' : 'xbox')

/** What is written on the buttons. */
export const LABELS: Record<PadFamily, Record<'down' | 'right' | 'left' | 'up' | 'leftBumper' | 'rightBumper' | 'leftTrigger' | 'rightTrigger' | 'view' | 'menu', string>> = {
  xbox: { down: 'A', right: 'B', left: 'X', up: 'Y', leftBumper: 'LB', rightBumper: 'RB', leftTrigger: 'LT', rightTrigger: 'RT', view: 'Affichage', menu: 'Menu' },
  playstation: { down: '✕', right: '○', left: '□', up: '△', leftBumper: 'L1', rightBumper: 'R1', leftTrigger: 'L2', rightTrigger: 'R2', view: 'Create', menu: 'Options' },
}
