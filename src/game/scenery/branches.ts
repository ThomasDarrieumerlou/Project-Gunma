import { BufferGeometry, Float32BufferAttribute, Mesh, type Group, type Material } from 'three'
import type { Branch, Track } from '../track'
import { buildAll, squareOf, type Plan } from './plots'
import { createAsphalt, REACH, ROAD_ATTRIBUTE } from './surfaces'
import { groundSettings } from './surfaceSettings'
import type { Terrain } from './terrain'

/** The first metres of the small roads. Only drawn: a car drives on the ground under them. Metres. */
export const branchSettings = {
  /** Between two rows of points. */
  step: 1.5,
  /** Over the ground, or it would show through. */
  lift: 0.08,
  /** Added on each side at the mouth, and how far it goes. */
  flare: { width: 2.2, length: 5 },
}

const ACROSS = [-1, -0.5, 0, 0.5, 1]
const UNDER = { asphalt: 0.06, gravel: 0.4 } // below the road that it leaves: deep enough for gravel to stop at its edge
const CLIMB = 0.4 // rise across, per metre from the middle

interface Piece {
  positions: number[]
  road: number[]
  indices: number[]
}

/** Asphalt or gravel, lying on the ground as it is drawn. */
export function planBranches(branches: Branch[], tracks: Track[], terrain: Terrain): Plan {
  const asphalt = createAsphalt()
  const plots = [...Map.groupBy(branches, ({ surface, points: [start] }) => `${surface} ${squareOf(...start!)}`).values()].map((same) => {
    const [x, z] = same[0]!.points[0]!
    return { x, z, build: () => [createPiece(same, tracks, terrain, same[0]!.surface === 'asphalt' ? asphalt : terrain.material)] }
  })
  return plots.length ? { plots, materials: [asphalt] } : { plots }
}

export const createBranches = (...all: Parameters<typeof planBranches>): Group => buildAll(planBranches(...all))

/** Small roads of the same surface. */
function createPiece(branches: Branch[], tracks: Track[], terrain: Terrain, material: Material): Mesh {
  const { step, lift, flare } = branchSettings
  const { positions, road: attribute, indices }: Piece = { positions: [], road: [], indices: [] }
  for (const { road, at, width, surface, points } of branches) {
    const track = tracks[road]!
    // Its first row lies under the road, so that no gap shows when it leaves at an angle.
    const back = width / 2 + 1
    const line = resample(points, step, back)
    let from = at
    line.forEach(([x, z, dirX, dirZ], row) => {
      const along = row * step - back
      const wide = Math.max(0, 1 - Math.max(0, along) / flare.length)
      const half = width / 2 + Math.min(flare.width, width / 2) * wide * wide
      const first = positions.length / 3
      const heightOf = (px: number, pz: number) => {
        const beside = track.groundBeside(px, pz, from)
        const height = beside?.isPaved ? beside.height - UNDER[surface] : Math.max(terrain.heightAt(px, pz), beside?.height ?? -Infinity) + lift
        return { height, beside }
      }
      const middle = heightOf(x, z)
      from = middle.beside?.index ?? from
      for (const share of ACROSS) {
        const [px, pz] = [x - dirZ * half * share, z + dirX * half * share]
        // Where a wall or a bank ends at the mouth, the edge goes into it instead of climbing it.
        const height = Math.min(heightOf(px, pz).height, middle.height + CLIMB * half * Math.abs(share) + (middle.beside?.isPaved ? UNDER[surface] + lift : 0))
        positions.push(px, height, pz)
        // On asphalt, metres to the edge, which crumbles. On the ground, gravel that fades towards it, but not at the mouth.
        if (surface === 'asphalt') attribute.push(REACH - half * (1 - Math.abs(share)), (share + 1) / 2, along)
        else attribute.push(REACH - 2.4 * groundSettings.gravelWidth[1]! * share * share * (1 - Math.sqrt(wide)), 1, along)
      }
      if (row === 0) return
      for (let k = 0; k < ACROSS.length - 1; k++) {
        const [a, b] = [first + k, first + k - ACROSS.length]
        indices.push(b, b + 1, a, a, b + 1, a + 1)
      }
    })
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute(ROAD_ATTRIBUTE, new Float32BufferAttribute(attribute, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return new Mesh(geometry, material)
}

/** Spots every `step` metres as [x, z, direction], starting `back` metres before the line. */
export function resample(points: Branch['points'], step: number, back = 0): [x: number, z: number, dirX: number, dirZ: number][] {
  const spots: [number, number, number, number][] = []
  let next = -back
  let done = 0
  points.slice(1).forEach(([bx, bz], i) => {
    const [ax, az] = points[i]!
    const size = Math.hypot(bx - ax, bz - az)
    if (!size) return
    const [dirX, dirZ] = [(bx - ax) / size, (bz - az) / size]
    for (; next <= done + size; next += step) spots.push([ax + dirX * (next - done), az + dirZ * (next - done), dirX, dirZ])
    done += size
  })
  return spots
}
