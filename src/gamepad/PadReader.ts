import type { Controls } from '../game/car'
import type { GamepadLink, Look, Rumble } from '../game/controls'
import { BUTTONS, DRIVING, padSettings, readControls, readLook, stick, trigger } from './layout'

export type Direction = 'up' | 'down' | 'left' | 'right'

/** What the gamepad moves on the map. */
export interface PadMap {
  /** Pixels. */
  panBy(x: number, y: number): void
  zoomBy(levels: number): void
  /** Picks what is under the aim. */
  pick(): void
}

/** What a gamepad can do to the page. */
export interface PadTarget {
  press(code: string): void
  move(direction: Direction): void
  /** False when nothing holds the focus. */
  activate(): boolean
  back(): void
  /** The gamepad is the device in hand. */
  touched(): void
}

const QUIET: Rumble = { strong: 0, weak: 0, brake: 0, lock: 0 }
const STILL: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false }
const SHAKE = { every: 0.07, lasts: 120, least: 0.04 } // seconds, milliseconds, and share of the motors under which they rest
/**
 * Where braking is felt, as shares of its strength: under each trigger, and in the handles. Many gamepads, or their driver, leave the triggers
 * still without saying so: the handles always say it too. `rest`: what is left between two beats.
 */
const BRAKING = { left: 1, right: 0.4, strong: 0.45, weak: 0.6, rest: 0.1 }
const PUSHED = 0.5 // share of a stick that counts as a direction
const DIRECTIONS: [Direction, number, axis: number, sign: number][] = [
  ['up', BUTTONS.padUp, 1, -1],
  ['down', BUTTONS.padDown, 1, 1],
  ['left', BUTTONS.padLeft, 0, -1],
  ['right', BUTTONS.padRight, 0, 1],
]

/** Newer than the types of TypeScript: some gamepads have a motor in each trigger. */
type Motors = Omit<GamepadHapticActuator, 'playEffect'> & {
  effects?: readonly string[]
  playEffect?: (kind: string, effect: GamepadEffectParameters & { leftTrigger?: number; rightTrigger?: number }) => Promise<unknown>
}

/** Reads the gamepad in use: to drive, or to go through the menus and the map. */
export class PadReader implements GamepadLink {
  /** In a menu, the same buttons move the focus. */
  mode: 'drive' | 'menu' = 'menu'
  map: PadMap | null = null
  canRumble = true
  private readonly held = new Set<number>()
  private direction: Direction | null = null
  private untilRepeat = 0
  private shake: Rumble = { ...QUIET }
  /** One order out of two: the beats of the brakes. */
  private isBeat = false
  private shookAt = -Infinity

  constructor(
    private readonly find: () => Gamepad | null,
    private readonly target: PadTarget,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {}

  read(): Controls {
    const pad = this.mode === 'drive' ? this.find() : null
    return pad ? readControls(pad) : STILL
  }

  readLook(): Look {
    const pad = this.mode === 'drive' ? this.find() : null
    return pad ? readLook(pad) : { x: 0, y: 0 }
  }

  /** Called at each frame. The motors get a new order less often, with the hardest shake since the last one. */
  rumble(next: Rumble): void {
    const { shake } = this
    for (const key of Object.keys(shake) as (keyof Rumble)[]) shake[key] = Math.max(shake[key], next[key])
    const now = this.now()
    if (now - this.shookAt < SHAKE.every) return
    this.shookAt = now
    this.isBeat = !this.isBeat
    const brake = Math.max(shake.brake, shake.lock * (this.isBeat ? 1 : BRAKING.rest))
    const [strong, weak] = [Math.max(shake.strong, BRAKING.strong * brake), Math.max(shake.weak, BRAKING.weak * brake)]
    if (this.canRumble && Math.max(strong, weak, brake) > SHAKE.least) {
      // Some gamepads have no motor, or refuse the order when they have just been unplugged.
      const motors = this.find()?.vibrationActuator as Motors | null | undefined
      const kind = motors?.effects?.includes('trigger-rumble') ? 'trigger-rumble' : 'dual-rumble'
      const triggers = kind === 'trigger-rumble' && { leftTrigger: BRAKING.left * brake, rightTrigger: BRAKING.right * brake }
      void motors?.playEffect?.(kind, { duration: SHAKE.lasts, strongMagnitude: strong, weakMagnitude: weak, ...triggers })?.catch(() => {})
    }
    this.shake = { ...QUIET }
  }

  /** Buttons and menus. To call at each frame, whatever is on screen. */
  update(delta: number): void {
    const pad = this.find()
    if (!pad) return this.held.clear()
    const pressed = pad.buttons.flatMap(({ pressed: isDown }, i) => (isDown && !this.held.has(i) ? [i] : []))
    if (pressed.length || [0, 1, 2, 3].some((axis) => Math.abs(stick(pad, axis)) > PUSHED)) this.target.touched()
    if (this.mode === 'drive') this.drive(pressed)
    else this.browse(pad, pressed, delta)
    this.held.clear()
    pad.buttons.forEach(({ pressed: isDown }, i) => isDown && this.held.add(i))
  }

  private drive(pressed: number[]): void {
    for (const button of pressed) if (DRIVING[button]) this.target.press(DRIVING[button])
  }

  private browse(pad: Gamepad, pressed: number[], delta: number): void {
    const { map, target } = this
    if (pressed.includes(BUTTONS.down) && !target.activate()) map?.pick()
    if (pressed.includes(BUTTONS.right)) target.back()
    if (pressed.includes(BUTTONS.view)) target.press('KeyM')
    if (pressed.includes(BUTTONS.menu)) target.press('Escape')
    if (map) {
      const [x, y] = [stick(pad, 0), stick(pad, 1)]
      if (x || y) map.panBy(x * padSettings.pan * delta, y * padSettings.pan * delta)
      const zoom = trigger(pad, BUTTONS.rightTrigger) - trigger(pad, BUTTONS.leftTrigger)
      if (zoom) map.zoomBy(zoom * padSettings.zoom * delta)
    }
    // The stick moves the map when there is one.
    const [next] = DIRECTIONS.find(([, button, axis, sign]) => pad.buttons[button]?.pressed || (!map && stick(pad, axis) * sign > PUSHED)) ?? [null]
    const isNew = next !== this.direction
    this.direction = next
    this.untilRepeat -= delta
    if (!next || (!isNew && this.untilRepeat > 0)) return
    this.untilRepeat = padSettings.repeat[isNew ? 0 : 1]
    target.move(next)
  }
}
