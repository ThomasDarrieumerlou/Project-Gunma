import type { Vector3 } from 'three'

/** Something heavy pushing a thing that can give way. */
export interface Ram {
  /** Which one, as given to the physics engine. */
  id: number
  point: Vector3
  /** Horizontal, towards what hits. */
  normal: Vector3
  /** Of what hits, m/s. */
  velocity: Vector3
  /** Kilograms. */
  mass: number
  /** Seconds the push lasts. */
  dt: number
}

/** Things that bend under a car: guard rails, poles. */
export interface Yielding {
  /** Whether it stands a hit at this speed, in m/s, without a mark. */
  holds(speed: number, id: number): boolean
  /** Gives way a little. Tells how it pushes back, in N·s, or null when it holds after all. */
  hit(ram: Ram): Vector3 | null
}
