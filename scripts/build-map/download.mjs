import { mkdir, readFile, writeFile } from 'node:fs/promises'

const RAW = new URL('../../data/raw/', import.meta.url)

const AT_ONCE = 6 // requests: these services are free, and shared
const waiting = []
let running = 0

/** Runs `task` as soon as fewer than AT_ONCE others are running. */
async function queue(task) {
  if (running >= AT_ONCE) await new Promise((resolve) => waiting.push(resolve))
  else running++
  try {
    return await task()
  } finally {
    if (waiting.length) waiting.shift()()
    else running--
  }
}

async function get(url, init = {}) {
  const headers = { 'User-Agent': 'road-geometry-fetch/1.0', ...init.headers }
  const response = await fetch(url, { ...init, headers })
  if (response.status === 404) return Buffer.alloc(0) // tile without data
  if (!response.ok) throw new Error(`${response.status} on ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

/** Downloads once, then reads from data/raw. An empty buffer means the source has nothing there. */
export async function download(name, url, init) {
  const file = new URL(name, RAW)
  try {
    return await readFile(file)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const data = await queue(() => get(url, init))
  await mkdir(RAW, { recursive: true })
  await writeFile(file, data)
  return data
}
