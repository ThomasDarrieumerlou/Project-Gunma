// For the tests only: a map of public/maps, as the game loads it.
import { readFileSync } from 'node:fs'
import { Blocks } from './blocks'
import { RoadNetwork } from './network'
import { Pavement } from './pavement'
import type { Jolt } from './physics/jolt'
import { World } from './physics/World'
import { Forest } from './scenery/forest'
import { Region } from './scenery/Region'
import { planSolids } from './scenery/solids'
import { Terrain } from './scenery/terrain'
import type { MapData } from './track'

const readBuffer = (file: string): ArrayBuffer => {
  const { buffer, byteOffset, length } = readFileSync(file)
  return buffer.slice(byteOffset, byteOffset + length) as ArrayBuffer
}

/** The roads and the ground, all of it at once. */
export function openMap(id: string) {
  const folder = `public/maps/${id}`
  const data = JSON.parse(readFileSync(`${folder}/track.json`, 'utf8')) as MapData
  const blocks = new Blocks(data.terrain, readBuffer(`${folder}/coarse.bin`), (block) => readBuffer(`${folder}/blocks/${block}.bin`), Infinity)
  const { originX, originZ, cell, cols, rows } = data.terrain
  blocks.need(originX, originZ, originX + cols * cell, originZ + rows * cell)
  const terrain = new Terrain(data.terrain, blocks)
  const pavement = new Pavement(data.pavement)
  return { data, terrain, pavement, network: new RoadNetwork(data.roads, pavement) }
}

/** Its world, where the scenery comes as soon as the car needs it. Without trees: nobody drives there. */
export function openWorld(jolt: Jolt, { data, terrain, network }: ReturnType<typeof openMap>): World {
  const world = new World(jolt, { terrain, tracks: network.tracks, rails: data.pavement.rails, isGradual: true })
  const forest = new Forest([], terrain, data)
  const region = new Region({ terrain, forest, plans: planSolids(network.tracks, terrain, data), world, distance: 300 })
  const follow = world.follow.bind(world)
  world.follow = (x, z) => {
    region.settle(x, z)
    follow(x, z)
  }
  return world
}
