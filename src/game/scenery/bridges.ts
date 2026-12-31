import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshLambertMaterial, type Material } from 'three'
import type { Bridge, Track } from '../track'
import type { Plan } from './plots'
import { sweep, type Section } from './sweep'

const LIP = 0.3 // edge of the deck, thinner than the beams that carry it
const OVERHANG = 0.1 // beyond the paved strip
const INSET = 0.7 // from the edge of the deck to the beams
const JOINT = 0.18 // half width of the steel joint between bridge and road
const JOINT_GAP = 0.03

/** Everything below the road surface: deck, abutments, joints with the road, and the ground underneath. */
export function planBridges(tracks: Track[], ground: Material): Plan {
  const concrete = new MeshLambertMaterial({ color: 0x777a76, side: DoubleSide, flatShading: true, dithering: true })
  const steel = new MeshLambertMaterial({ color: 0x8a9096, dithering: true })
  const gap = new MeshLambertMaterial({ color: 0x0c0d10 })
  const plots = tracks.flatMap((track) => track.bridges.map((bridge) => {
    const { from, to } = bridge
    const [x, , z] = track.points[(from + to) >> 1]!
    return {
      x, z,
      *build() {
        yield new Mesh(sweep(track, from, to, (i) => deckSection(track, bridge, i)), concrete)
        yield new Mesh(sweep(track, from, to, (i) => bedSection(track, bridge, i)), ground)
        for (const end of [from, to]) {
          yield new Mesh(createAbutment(track, bridge, end), concrete)
          yield new Mesh(createJoint(track, end, -JOINT, JOINT, 0.024), steel)
          yield new Mesh(createJoint(track, end, -JOINT_GAP, JOINT_GAP, 0.028), gap)
        }
      },
    }
  }))
  return plots.length ? { plots, materials: [concrete, steel, gap] } : { plots }
}

function deckSection(track: Track, { thickness }: Bridge, i: number): Section {
  const [left, right] = [-track.leftPaved[i]! - OVERHANG, track.rightPaved[i]! + OVERHANG]
  const lip = Math.min(LIP, thickness)
  const inset = Math.min(INSET, (right - left) / 4)
  return [
    [left + OVERHANG, -0.02],
    [left, -0.02],
    [left, -lip],
    [left + inset, -lip],
    [left + inset, -thickness],
    [right - inset, -thickness],
    [right - inset, -lip],
    [right, -lip],
    [right, -0.02],
    [right - OVERHANG, -0.02],
  ]
}

/** The ground below, from one edge of the road to the other. */
function bedSection(track: Track, bridge: Bridge, i: number): Section {
  const heights = bridge.bed[i - bridge.from]!
  return heights.map((height, k) => {
    const share = (2 * k) / (heights.length - 1) - 1
    const offset = share * (share < 0 ? track.leftPaved : track.rightPaved)[i]!
    return [offset, height - track.points[i]![1] - offset * track.banks[i]!]
  })
}

/** The wall that holds the road back at one end, from the surface down to the ground. */
function createAbutment(track: Track, bridge: Bridge, end: number): BufferGeometry {
  const positions = bedSection(track, bridge, end).flatMap(([offset, height]) => [
    ...track.pointAt(end, offset, -0.03),
    ...track.pointAt(end, offset, height - 0.3), // into the ground
  ])
  const indices: number[] = []
  for (let a = 0; a + 3 < positions.length / 3; a += 2) indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
  return flat(positions, indices)
}

/** A strip across the road, between two distances along it. */
function createJoint(track: Track, i: number, before: number, after: number, height: number): BufferGeometry {
  const [ax, , az] = track.points[i - 1]!
  const [bx, , bz] = track.points[i + 1]!
  const size = Math.hypot(bx - ax, bz - az)
  const slope = (track.points[i + 1]![1] - track.points[i - 1]![1]) / size
  const at = (offset: number, along: number) => {
    const [x, y, z] = track.pointAt(i, offset, height)
    return [x + ((bx - ax) / size) * along, y + slope * along, z + ((bz - az) / size) * along]
  }
  // Between the kerbs, and in two halves like the road, which can bend across.
  const offsets = [-track.left[i]!, 0, track.right[i]!]
  const positions = offsets.flatMap((offset) => [...at(offset, before), ...at(offset, after)])
  return flat(positions, [0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5])
}

function flat(positions: number[], indices: number[]): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}
