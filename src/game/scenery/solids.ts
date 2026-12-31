import type { Object3D } from 'three'
import type { MapData, Track } from '../track'
import type { Pavement } from '../pavement'
import { layStates } from '../roadStates'
import { planBranches } from './branches'
import { planBridges } from './bridges'
import { planBuildings } from './buildings'
import { planGroundMarks } from './groundMarks'
import { planParkings } from './parkings'
import { planPavement } from './pavement'
import type { Plan } from './plots'
import { planRoads } from './road'
import { planFalls, planGates, planRocks } from './sights'
import type { Terrain } from './terrain'
import { planTunnels } from './tunnels'
import { planWater } from './water'

/** The scenery a car can touch, apart from the ground and the trees. The physics engine reads `userData.solid` of its meshes. */
export function planSolids(tracks: Track[], terrain: Terrain, data: MapData): Plan[] {
  tracks.forEach((track, i) => layStates(track, i))
  return [
    planRoads(tracks, terrain),
    planTunnels(tracks),
    planBridges(tracks, terrain.material),
    planPavement(data.pavement, terrain),
    planBuildings(data.buildings),
    planGates(data.sights.gates, terrain),
  ]
}

/** What is only drawn. `lakes` are seen from everywhere: they do not wait. */
export function planDetails(tracks: Track[], terrain: Terrain, data: MapData, pavement: Pavement): { plans: Plan[]; lakes: Object3D[] } {
  const { lakes, ...water } = planWater(data)
  return {
    plans: [
      planGroundMarks(tracks),
      planParkings(data.parkings, pavement),
      water,
      planBranches(data.branches, tracks, terrain),
      planFalls(data.sights.falls, terrain),
      planRocks(data.sights.cliffs, terrain),
    ],
    lakes,
  }
}
