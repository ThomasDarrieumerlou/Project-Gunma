import { Recording } from './game/others/Recording'

// The cache of the browser: a run weighs half a megabyte, and `localStorage` holds five in all.
const CACHE = 'project-gunma:ghosts'
const address = (name: string) => `/ghost/${encodeURIComponent(name)}`

/** Null without one. A game never waits for, nor fails because of, a ghost. */
export async function readGhost(name: string): Promise<Recording | null> {
  try {
    const kept = await (await caches.open(CACHE)).match(address(name))
    return kept ? Recording.read(await kept.arrayBuffer()) : null
  } catch (cause) {
    console.warn('No ghost', cause)
    return null
  }
}

export async function saveGhost(name: string, run: Recording): Promise<void> {
  try {
    await (await caches.open(CACHE)).put(address(name), new Response(run.write()))
  } catch (cause) {
    console.warn('The ghost could not be kept', cause)
  }
}
