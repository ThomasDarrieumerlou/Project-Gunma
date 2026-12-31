import { Blocks } from './blocks'
import type { MapData } from './track'
import { Canopy, Vegetation } from './vegetation'

/** An entry of public/maps/index.json, written by scripts/build-map. */
export interface MapInfo {
  id: string
  name: string
  road: string
  arrival: string
  /** Metres of the time attack, then of all the roads. */
  length: number
  totalLength: number
  startHeight: number
  endHeight: number
  /** Its roads seen from above, the main one first: points east and south, in metres. */
  outline: [x: number, z: number][][]
  credits: { label: string; url: string }[]
}

export interface MapAssets {
  data: MapData
  /** Loaded piece by piece, around the car. */
  ground: Blocks
  vegetation: Vegetation
  canopy: Canopy
}

async function load(file: string, signal: AbortSignal): Promise<Response> {
  const response = await fetch(`${import.meta.env.BASE_URL}maps/${file}`, { signal })
  if (!response.ok) throw new Error(`${file}: ${response.status}`)
  return response
}

export async function loadMapList(signal: AbortSignal): Promise<MapInfo[]> {
  return (await load('index.json', signal)).json()
}

export async function loadMapAssets(id: string, signal: AbortSignal): Promise<MapAssets> {
  const files = await Promise.all(['track.json', 'coarse.bin', 'vegetation.bin'].map((file) => load(`${id}/${file}`, signal)))
  const [data, coarse, kinds] = await Promise.all([files[0]!.json() as Promise<MapData>, files[1]!.arrayBuffer(), files[2]!.arrayBuffer()])
  const { originX, originZ } = data.terrain
  const ground = new Blocks(data.terrain, coarse, async (block) => (await load(`${id}/blocks/${block}.bin`, signal)).arrayBuffer())
  return {
    data,
    ground,
    vegetation: new Vegetation({ ...data.vegetation, originX, originZ }, new Uint8Array(kinds)),
    canopy: new Canopy(data.terrain, ground),
  }
}
