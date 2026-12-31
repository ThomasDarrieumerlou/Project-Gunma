import { MathUtils } from 'three'
import type { Car, Contact, Controls } from './car'

/** How hard a gamepad shakes, 0 to 1: `strong` is deep, as a hit, and `weak` is fine, as a rough road. */
export interface Rumble {
  strong: number
  weak: number
  /** Under the finger that brakes: a steady push, then the beats of wheels about to lock. */
  brake: number
  lock: number
}

/** Where the player turns the view: to the right, and down. */
export interface Look {
  x: number
  y: number
}

/** Something to drive with, besides the keyboard. */
export interface GamepadLink {
  read(): Controls
  /** The stick of the view, -1 to 1. */
  readLook(): Look
  rumble(rumble: Rumble): void
}

/** Two devices at once: on each control, the one that asks for the most wins. */
export function mergeControls(a: Controls, b: Controls): Controls {
  return {
    throttle: Math.max(a.throttle, b.throttle),
    brake: Math.max(a.brake, b.brake),
    steer: Math.abs(b.steer) > Math.abs(a.steer) ? b.steer : a.steer,
    handbrake: a.handbrake || b.handbrake,
  }
}

/** What the car goes through, for the hands. Each number is the share of the motor it takes at its most. */
export const rumbleSettings = { impact: 1, scrape: 0.35, pothole: 0.6, strip: 0.75, slide: 0.35, grass: 0.4, rough: 0.25, bang: 0.35, gutter: 0.35, tone: 0.45, coating: 0.2, crack: 0.6, plastic: 0.4 }

/** `from`: pressure on the brake that starts to be felt. `edge`: share of what the tyres can give where the beats start, then where they are at their most. */
export const brakeFeel = { from: 0.35, steady: 0.3, edge: [0.8, 1], lock: 1 } as const

export function feel(car: Pick<Car, 'speed' | 'road' | 'roughness' | 'readTyres' | 'readBraking' | 'gutter' | 'tone' | 'coating'>, { impact, scrape, jolt, strip, clank, crack, plastic }: Pick<Contact, 'impact' | 'scrape' | 'jolt' | 'strip' | 'clank' | 'crack' | 'plastic'>, bang: number): Rumble {
  const s = rumbleSettings
  const upTo = (value: number, full: number) => Math.min(1, value / full)
  const pace = upTo(car.speed, 20)
  const { pressure, load } = car.readBraking()
  return {
    strong: Math.max(s.impact * upTo(impact, 12), Math.max(s.crack * crack, s.plastic * plastic) * pace, s.scrape * upTo(scrape, 12), jolt > 0.5 ? s.pothole * upTo(jolt, 1.2) * pace : 0),
    weak: Math.max(s.strip * Math.max(strip, clank) * pace, s.gutter * car.gutter * pace, car.tone ? s.tone : 0, s.coating * car.coating * pace, s.slide * car.readTyres().slide, (car.road.onGrass ? s.grass : s.rough * car.roughness) * pace, s.bang * bang),
    brake: brakeFeel.steady * Math.max(0, (pressure - brakeFeel.from) / (1 - brakeFeel.from)),
    lock: brakeFeel.lock * MathUtils.smoothstep(load, ...brakeFeel.edge) * upTo(car.speed, 8),
  }
}
