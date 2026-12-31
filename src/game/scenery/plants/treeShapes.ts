import { BufferGeometry, Float32BufferAttribute, MathUtils, Vector3 } from 'three'
import { LEAF_CELLS, LEAF_GRID, type LeafCell } from './leafPicture'

/**
 * Height of the lowest branches of a round crown, at some distance from its trunk. Both for a tree of 1 by 1.
 * Nothing of a tree that may stand over a road is lower.
 */
export const undersideAt = (out: number) => MathUtils.mapLinear(MathUtils.clamp(out, 0.08, 0.8), 0.08, 0.8, 0.3, 0.4)

type Spot = [x: number, y: number, z: number]

/**
 * A tree of 1 by 1: x and z go to the end of its branches, y to its top. Attributes:
 * `position` is the middle of a clump of leaves, or a point of the wood. `leaf`: x and y from that middle in radii, once turned
 * towards the eye, then u and v in the picture of the leaves.
 */
class Builder {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly leaves: number[] = []
  private readonly indices: number[] = []
  constructor(private readonly slender: number, private seed = 11) {}

  random(low = 0, high = 1): number {
    this.seed = (this.seed * 16807) % 2147483647
    return low + ((high - low) * this.seed) / 2147483647
  }

  /** Wood from one spot to another. */
  tube(from: Spot, to: Spot, [thick, thin]: [number, number], sides = 4): void {
    const first = this.count
    const [a, b] = [new Vector3(from[0], from[1] / this.slender, from[2]), new Vector3(to[0], to[1] / this.slender, to[2])]
    const way = b.clone().sub(a).normalize()
    const right = new Vector3(0, 0, 1).cross(way)
    if (right.lengthSq() < 0.01) right.set(1, 0, 0)
    right.normalize()
    const front = way.clone().cross(right)
    for (const [end, radius, v] of [[a, thick, 0.05], [b, thin, 0.95]] as const) {
      for (let i = 0; i <= sides; i++) {
        const turn = (i / sides) * 2 * Math.PI
        const out = right.clone().multiplyScalar(Math.cos(turn)).addScaledVector(front, Math.sin(turn))
        this.add([end.x + radius * out.x, (end.y + radius * out.y) * this.slender, end.z + radius * out.z], out, [0, 0], 'wood', 0.05 + (0.9 * i) / sides, v)
      }
    }
    for (let i = 0; i < sides; i++) {
      const [p, q] = [first + i, first + i + sides + 1]
      this.indices.push(p, p + 1, q, p + 1, q + 1, q)
    }
  }

  /** The dark inside of a crown: hides the leaves behind, thus spares them to the graphics card. Heights and radii from the bottom. */
  core(rings: [height: number, radius: number][], center: [number, number] = [0, 0], sides = 6): void {
    const first = this.count
    for (const [height, radius] of rings) {
      for (let i = 0; i < sides; i++) {
        const turn = (i / sides) * 2 * Math.PI
        const out = new Vector3(Math.cos(turn), 0.2, Math.sin(turn))
        this.add([center[0] + radius * out.x, height, center[1] + radius * out.z], out, [0, 0], 'shade', 0.5, 0.5)
      }
    }
    for (let ring = 0; ring + 1 < rings.length; ring++) {
      for (let i = 0; i < sides; i++) {
        const [p, q] = [first + ring * sides + i, first + ring * sides + ((i + 1) % sides)]
        this.indices.push(p, p + sides, q, q, p + sides, q + sides)
      }
    }
  }

  /** A clump of leaves that always faces the eye. `out`: which way the light sees it. */
  clump(cell: LeafCell, at: Spot, out: Vector3, size: number, turn = 0): void {
    const first = this.count
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const [x, y] = [(2 * u - 1) * size, (2 * v - 1) * size]
      this.add(at, out, [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)], cell, u, v)
    }
    this.indices.push(first, first + 1, first + 2, first + 1, first + 3, first + 2)
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3))
    geometry.setAttribute('leaf', new Float32BufferAttribute(this.leaves, 4))
    geometry.setIndex(this.indices)
    return geometry
  }

  private get count(): number {
    return this.positions.length / 3
  }

  private add(at: Spot, normal: Vector3, corner: [number, number], cell: LeafCell, u: number, v: number): void {
    const [cx, cy] = LEAF_CELLS[cell]
    this.positions.push(...at)
    this.normals.push(...normal.clone().normalize().toArray())
    this.leaves.push(...corner, (cx + 0.01 + 0.98 * u) / LEAF_GRID[0], (cy + 0.01 + 0.98 * v) / LEAF_GRID[1])
  }
}

const GOLDEN = 2.39996

interface Cedar {
  seed: number
  /** Height of the first branches. */
  from: number
  count: number
  wide: number
  /** 1 for a cone, less for a tree that stays wide up to its top. */
  taper: number
  /** Share of the branches that broke. */
  broken: number
}

/** A straight trunk, bare at its foot as in a plantation, and branches that hang in tiers. */
function createCedar({ seed, from, count, wide, taper, broken }: Cedar): BufferGeometry {
  const tree = new Builder(SLENDER, seed)
  tree.tube([0, 0, 0], [0, 0.92, 0], [0.085, 0.012], 5)
  const dark = wide * (1 - 1.6 * broken) // thinner where branches are missing: it would show
  tree.core([[from + 0.1, 0.03], [from + 0.18, 0.32 * dark], [0.62, 0.2 * dark], [0.86, 0.02]])
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1)
    if (t < 0.85 && tree.random() < broken) continue
    const reach = wide * (1 - t) ** taper * Math.min(1, 0.7 + 3 * t)
    const [turn, out] = [i * GOLDEN + tree.random(-0.3, 0.3), reach * tree.random(0.5, 1.05)]
    const size = MathUtils.lerp(0.42, 0.2, t) * tree.random(0.85, 1.15)
    tree.clump('cedar', [out * Math.cos(turn), from + 0.02 + (0.945 - from) * t, out * Math.sin(turn)], new Vector3(Math.cos(turn), 0.45 + t, Math.sin(turn)), size, tree.random(-0.25, 0.25))
  }
  return tree.build()
}

/** A red pine of the ridges: a trunk that turns, and flat pads of needles at the end of a few branches. */
function createPine(seed: number, pads: number): BufferGeometry {
  const tree = new Builder(SLENDER, seed)
  const bends: Spot[] = [[0, 0, 0]]
  for (let i = 1; i <= 4; i++) bends.push([tree.random(-0.16, 0.16), i * 0.215, tree.random(-0.16, 0.16)])
  bends.slice(1).forEach((to, i) => tree.tube(bends[i]!, to, [0.085 - 0.018 * i, 0.067 - 0.018 * i], 5))
  for (let i = 0; i < pads; i++) {
    const t = i / (pads - 1)
    const turn = i * GOLDEN + tree.random(-0.4, 0.4)
    const out = MathUtils.lerp(0.66, 0.08, t ** 1.6) * tree.random(0.75, 1.1)
    const y = 0.46 + 0.44 * t
    const bend = Math.min(3, Math.floor(y / 0.215))
    const root = bends[bend]!.map((value, k) => MathUtils.lerp(value, bends[bend + 1]![k]!, y / 0.215 - bend)) as Spot
    const end: Spot = [root[0] + out * Math.cos(turn), y, root[2] + out * Math.sin(turn)]
    tree.tube([root[0], y - 0.04, root[2]], end, [0.022, 0.008], 3)
    for (let k = 0; k < 4; k++) {
      const [round, off] = [turn + k * 1.6, k ? 0.2 : 0]
      const spot: Spot = [end[0] + off * Math.cos(round), y + 0.02 + 0.012 * k, end[2] + off * Math.sin(round)]
      const far = Math.hypot(spot[0], spot[2])
      if (far > 0.95) for (const axis of [0, 2]) spot[axis]! *= 0.95 / far
      tree.clump('needles', spot, new Vector3(0.6 * Math.cos(round), 1, 0.6 * Math.sin(round)), tree.random(0.24, 0.31), tree.random(-0.2, 0.2))
    }
  }
  return tree.build()
}

interface Crown {
  seed: number
  /** Height of its middle, half its height, and half its width. */
  middle: number
  half: number
  wide: number
  count: number
  size: number
  limbs: number
  /** Height where the trunk forks. */
  fork: number
  /** Shares of its height with leaves in tiers, open between them. 0 for a full crown. */
  tiers: number
  /** How far it is from a regular one, as a share of its width. */
  uneven: number
  leaf: 'broad' | 'loose'
}

function createRound({ seed, middle, half, wide, count, size, limbs, fork, tiers, uneven, leaf }: Crown): BufferGeometry {
  const tree = new Builder(SLENDER, seed)
  const phase = tree.random(0, 6)
  /** The crown goes further on some sides than on others. */
  const wideAt = (turn: number) => wide * (1 - uneven * (0.5 + 0.35 * Math.sin(turn + phase) + 0.15 * Math.sin(3 * turn + 2 * phase)))
  const top: Spot = [tree.random(-0.08, 0.08), fork, tree.random(-0.08, 0.08)]
  tree.tube([0, 0, 0], top, [0.075, 0.05], 5)
  for (let i = 0; i < limbs; i++) {
    const turn = i * GOLDEN + tree.random(-0.3, 0.3)
    const out = wideAt(turn) * tree.random(0.35, 0.5)
    const end: Spot = [out * Math.cos(turn), middle + half * tree.random(-0.15, 0.3), out * Math.sin(turn)]
    tree.tube([top[0], fork - 0.02, top[2]], end, [0.034, 0.008])
    for (const side of [-0.6, 0.6]) {
      const bend = turn + side
      const far = wideAt(bend) * tree.random(0.5, 0.62)
      tree.tube([end[0] * 0.7, MathUtils.lerp(fork, end[1], 0.7), end[2] * 0.7], [far * Math.cos(bend), middle + half * tree.random(-0.2, 0.35), far * Math.sin(bend)], [0.013, 0.003], 3)
    }
  }
  if (!tiers) tree.core([[middle - 0.55 * half, 0.1], [middle - 0.3 * half, 0.42 * wide], [middle + 0.3 * half, 0.44 * wide], [middle + 0.62 * half, 0.08]])
  for (let i = 0; i < count; i++) {
    const [turn, up] = [i * GOLDEN + phase, 1 - (1.75 * (i + 0.5)) / count] // few below
    const flat = Math.sqrt(1 - up * up)
    const depth = tree.random(0.62, 0.9)
    const own = size * tree.random(0.75, 1.25)
    const out = Math.min(1 - own, wideAt(turn) * flat * depth)
    const level = tiers ? (Math.round(((up + 1) / 2) * tiers) / tiers) * 2 - 1 : up
    const lift = 1 - 0.6 * uneven * (0.5 + 0.5 * Math.sin(2 * turn + phase))
    const y = Math.min(0.985 - 0.55 * own * SLENDER, Math.max(undersideAt(out) + 0.8 * own * SLENDER, middle + half * level * depth * (level > 0 ? lift : 1)))
    tree.clump(leaf, [out * Math.cos(turn), y, out * Math.sin(turn)], new Vector3(flat * Math.cos(turn), up + 0.6, flat * Math.sin(turn)), own, tree.random(-0.5, 0.5))
  }
  return tree.build()
}

/** Several stems from the same roots, that lean out under their leaves. */
function createBamboo(seed: number, stems: number): BufferGeometry {
  const tree = new Builder(SLENDER, seed)
  for (let stem = 0; stem < stems; stem++) {
    const turn = stem * GOLDEN
    const [foot, lean, tall] = [tree.random(0.1, 0.35), tree.random(0.4, 0.62), tree.random(0.72, 0.95)]
    const at = (t: number): Spot => {
      const out = foot + (lean - foot) * t * t
      return [out * Math.cos(turn), tall * t, out * Math.sin(turn)]
    }
    tree.tube(at(0), at(0.55), [0.016, 0.013], 3)
    tree.tube(at(0.55), at(1), [0.013, 0.005], 3)
    for (let i = 0; i < 6; i++) {
      const spot = at(0.5 + (0.5 * i) / 5)
      const [bend, off] = [turn + i * GOLDEN, 0.13]
      tree.clump('bamboo', [spot[0] + off * Math.cos(bend), spot[1], spot[2] + off * Math.sin(bend)], new Vector3(Math.cos(bend), 0.6, Math.sin(bend)), tree.random(0.24, 0.31), tree.random(-0.4, 0.4))
    }
  }
  return tree.build()
}

function createBush(seed: number, leaf: 'broad' | 'loose', count: number): BufferGeometry {
  const tree = new Builder(BUSHY, seed)
  for (let i = 0; i < 4; i++) tree.tube([0, 0, 0], [0.4 * Math.cos(i * GOLDEN), 0.6, 0.4 * Math.sin(i * GOLDEN)], [0.03, 0.01], 3)
  tree.core([[0.04, 0.2], [0.28, 0.32], [0.52, 0.1]])
  for (let i = 0; i < count; i++) {
    const up = 1 - (1.15 * (i + 0.5)) / count // down to the ground
    const flat = Math.sqrt(1 - up * up)
    const turn = i * GOLDEN
    const out = 0.62 * flat * tree.random(0.7, 1)
    tree.clump(leaf, [out * Math.cos(turn), 0.24 + 0.48 * Math.max(0, up) * tree.random(0.75, 1), out * Math.sin(turn)], new Vector3(flat * Math.cos(turn), up + 0.5, flat * Math.sin(turn)), tree.random(0.28, 0.38), tree.random(-0.5, 0.5))
  }
  return tree.build()
}

/** Radius for a height of 1, as they mostly stand: the leaves are not stretched. */
const SLENDER = 0.24
const BUSHY = 0.62

interface TreeSpec {
  family: 'cedar' | 'pine' | 'round' | 'birch' | 'bamboo' | 'bush'
  build: () => BufferGeometry
}

const OAK: Crown = { seed: 11, middle: 0.68, half: 0.33, wide: 0.95, count: 30, size: 0.35, limbs: 5, fork: 0.36, tiers: 0, uneven: 0.2, leaf: 'broad' }
const round = (more: Partial<Crown>): TreeSpec => ({ family: 'round', build: () => createRound({ ...OAK, ...more }) })
const cedar = (more: Partial<Cedar>): TreeSpec => ({ family: 'cedar', build: () => createCedar({ seed: 11, from: 0.22, count: 44, wide: 0.72, taper: 0.75, broken: 0, ...more }) })

/** Every shape of tree. Add one here, then its share in `forestSettings.shapes`. */
export const treeShapes = {
  cedar: cedar({}),
  cedarSlim: cedar({ seed: 23, from: 0.42, count: 34, wide: 0.5, taper: 0.6 }),
  cedarOld: cedar({ seed: 37, from: 0.3, count: 46, wide: 0.8, taper: 0.5, broken: 0.3 }),
  cedarFull: cedar({ seed: 53, from: 0.1, count: 48, wide: 0.78, taper: 0.95 }),
  pine: { family: 'pine', build: () => createPine(19, 9) },
  pineTall: { family: 'pine', build: () => createPine(71, 7) },
  oak: round({}),
  oakWide: round({ seed: 29, middle: 0.64, half: 0.27, wide: 1, count: 32, uneven: 0.35 }),
  zelkova: round({ seed: 41, middle: 0.72, half: 0.28, wide: 1, size: 0.32, limbs: 6, fork: 0.3, uneven: 0.25 }),
  beech: round({ seed: 59, middle: 0.67, half: 0.34, wide: 0.72, count: 28, size: 0.32, limbs: 6, fork: 0.4, uneven: 0.3, leaf: 'loose' }),
  maple: round({ seed: 67, half: 0.31, wide: 1, count: 28, size: 0.32, fork: 0.34, tiers: 4, uneven: 0.3, leaf: 'loose' }),
  mapleLow: round({ seed: 83, middle: 0.63, half: 0.26, wide: 1, count: 26, size: 0.34, fork: 0.3, tiers: 3, uneven: 0.45, leaf: 'loose' }),
  birch: { family: 'birch', build: () => createRound({ ...OAK, seed: 97, middle: 0.7, half: 0.3, wide: 0.6, count: 24, size: 0.27, limbs: 5, fork: 0.52, uneven: 0.35, leaf: 'loose' }) },
  bamboo: { family: 'bamboo', build: () => createBamboo(11, 5) },
  bambooDense: { family: 'bamboo', build: () => createBamboo(43, 7) },
  bush: { family: 'bush', build: () => createBush(11, 'broad', 13) },
  bushLoose: { family: 'bush', build: () => createBush(61, 'loose', 15) },
} satisfies Record<string, TreeSpec>

export type TreeShape = keyof typeof treeShapes
/** Their order gives the first number of `instanceColor`. */
export const TREE_SHAPES = Object.keys(treeShapes) as TreeShape[]
export const familyOf = (shape: TreeShape): TreeSpec['family'] => treeShapes[shape].family
export const slenderOf = (shape: TreeShape) => (familyOf(shape) === 'bush' ? BUSHY : SLENDER)
/** Those that can stand without leaves. */
export const canBeBare = (shape: TreeShape) => ['round', 'birch', 'bush'].includes(familyOf(shape))
