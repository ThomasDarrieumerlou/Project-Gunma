import type JoltModule from 'jolt-physics'

/** The physics engine, once loaded. https://github.com/jrouwe/JoltPhysics.js */
export type Jolt = typeof JoltModule

let loading: Promise<Jolt> | undefined

/** Loaded once, with the first game. */
export function loadJolt(): Promise<Jolt> {
  loading ??= import('jolt-physics').then(({ default: start }) => start())
  return loading
}
