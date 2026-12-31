import { BufferAttribute, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshLambertMaterial, Sphere, Vector3 } from 'three'
import { chanceAt } from '../forest'
import { groundWeather, sharedNoiseTexture } from '../surfaces'
import { groundSettings, snowSettings } from '../surfaceSettings'
import type { Meadow } from './meadow'
import { grassLayers, grassSettings, type BladeId, type GrassLayer, type PlantLevel } from './plantSettings'

const BUDGET = 0.6 // milliseconds per frame to plant
const FRAME = 1000 / 60
const HURRY = 1.5 // the same while some is missing close to the camera
const BEHIND = 12 // metres: further behind the camera, grass can wait
const FULL = 0.35 // share of the distance with all the grass
const LEAST = 0.25 // share of the tufts left at the end
const KINDS = Object.keys(grassSettings.blades) as BladeId[]

/** A square of ground with its grass. It serves again elsewhere once it is behind. */
interface Patch {
  mesh: Mesh<InstancedBufferGeometry, MeshLambertMaterial>
  col: number
  row: number
  /** Spots tried so far, and tufts found. */
  tried: number
  count: number
  roads: ReturnType<Meadow['roadsAround']>
}

/** Real blades of grass around the camera, planted as it moves. Always the same at the same place. */
export class Grass {
  readonly root = new Group()
  private readonly rings: Ring[]

  constructor(meadow: Meadow, level: PlantLevel) {
    this.rings = level.grass ? [new Ring(meadow, grassLayers.wide, level.meadow, level.density), new Ring(meadow, grassLayers.fine, level.grass, level.density)] : []
    for (const mesh of this.rings.map(({ root }) => root)) this.root.add(mesh) // may be none
  }

  /** `ahead`: where the camera looks. */
  update(eye: Vector3, ahead: Vector3): void {
    for (const ring of this.rings) ring.update(eye, ahead)
  }

  /** A wheel went over it. It stays down until the car is far. */
  flatten(x: number, z: number, radius: number): void {
    for (const ring of this.rings) ring.flatten(x, z, radius)
  }
}

/** One layer of it. */
class Ring {
  readonly root = new Group()
  private readonly patches: Patch[] = []
  private readonly side: number
  private readonly tries: number
  private lastTime = 0
  private middle = { col: NaN, row: NaN }

  /** `reach`: metres around the camera. `density`: share of the tufts that are kept. */
  constructor(private readonly meadow: Meadow, private readonly layer: GrassLayer, private readonly reach: number, private readonly density: number) {
    const { cell, perSquareMetre, ahead } = layer
    this.side = 2 * Math.ceil((reach + ahead) / cell) + 1
    this.tries = Math.round(cell * cell * perSquareMetre)
    const blades = createTuft(layer)
    const material = this.createMaterial()
    for (let i = 0; i < this.side ** 2; i++) {
      const geometry = new InstancedBufferGeometry()
      geometry.setIndex(blades.index)
      geometry.setAttribute('position', blades.position)
      geometry.setAttribute('normal', blades.position) // never read, but without one Three.js shades each face apart
      geometry.setAttribute('spot', new InstancedBufferAttribute(new Float32Array(4 * this.tries), 4))
      geometry.setAttribute('look', new InstancedBufferAttribute(new Uint8Array(4 * this.tries), 4, true))
      geometry.instanceCount = 0
      geometry.boundingSphere = new Sphere(new Vector3(), cell)
      const mesh = new Mesh(geometry, material)
      mesh.matrixAutoUpdate = false
      this.patches.push({ mesh, col: NaN, row: NaN, tried: this.tries, count: 0, roads: [] })
      this.root.add(mesh)
    }
  }

  update({ x, z }: Vector3, ahead: Vector3): void {
    const { reach, tries: TRIES, layer: { cell: CELL, ahead: AHEAD, blades } } = this
    const [col, row] = [Math.floor(x / CELL), Math.floor(z / CELL)]
    if (col !== this.middle.col || row !== this.middle.row) this.aim(col, row)
    const goneAt = (patch: Patch) => Math.hypot(Math.max(0, Math.abs((patch.col + 0.5) * CELL - x) - CELL / 2), Math.max(0, Math.abs((patch.row + 0.5) * CELL - z) - CELL / 2)) / reach
    // First what will be seen soon, and of each square only the tufts that show at its distance, or a little closer.
    const late = this.patches
      .map((patch) => ({ patch, gone: goneAt(patch), goal: Math.min(TRIES, Math.ceil(TRIES * (keptAt(goneAt(patch) - AHEAD / reach) + 0.05))) }))
      .filter(({ patch, gone, goal }) => patch.tried < goal && gone < 1 + AHEAD / reach && ((patch.col + 0.5) * CELL - x) * ahead.x + ((patch.row + 0.5) * CELL - z) * ahead.z > -BEHIND)
      .sort((a, b) => a.gone - b.gone)
    const hasJumped = late.length > this.patches.length * 0.3 && late.every(({ patch }) => !patch.tried)
    const start = performance.now()
    // At a constant speed, whatever the number of pictures per second.
    const frames = Math.min(3, (start - this.lastTime) / FRAME)
    this.lastTime = start
    const budget = (late[0] && late[0].gone < 0.6 ? HURRY : BUDGET) * frames
    for (const { patch, goal } of late) {
      while (patch.tried < goal && (hasJumped || performance.now() - start < budget)) this.plant(patch, Math.min(60, goal - patch.tried))
      if (patch.tried < goal) break
    }
    for (const patch of this.patches) {
      const gone = goneAt(patch)
      // In the order they were tried, thus spread over the whole square. The shader has already sunk those left out.
      const { geometry } = patch.mesh
      geometry.instanceCount = Math.min(patch.count, Math.ceil(((patch.count * TRIES) / Math.max(1, patch.tried)) * keptAt(gone) * 1.1))
      geometry.setDrawRange(0, 3 * this.layer.triangles * Math.ceil(blades * (gone < 0.3 ? 1 : gone < 0.6 ? 0.7 : 0.5))) // wider ones, further
      patch.mesh.visible = geometry.instanceCount > 0
    }
  }

  flatten(x: number, z: number, radius: number): void {
    const CELL = this.layer.cell
    const [col, row] = [Math.floor(x / CELL), Math.floor(z / CELL)]
    const patch = this.patches.find((one) => one.col === col && one.row === row)
    if (!patch) return
    const { spot, look } = patch.mesh.geometry.attributes as Record<'spot' | 'look', InstancedBufferAttribute>
    for (let i = 0; i < patch.count; i++) {
      if (look.array[4 * i + 3] || Math.abs(spot.array[4 * i]! - x) > radius || Math.abs(spot.array[4 * i + 2]! - z) > radius) continue
      look.array[4 * i + 3] = 255
      look.addUpdateRange(4 * i, 4)
      look.needsUpdate = true
    }
  }

  /** Each patch keeps its place in a grid that wraps around: moving by one square changes one line of them. */
  private aim(col: number, row: number): void {
    this.middle = { col, row }
    const { side, layer: { cell: CELL } } = this
    const half = (side - 1) / 2
    for (let c = col - half; c <= col + half; c++) {
      for (let r = row - half; r <= row + half; r++) {
        const patch = this.patches[wrap(c, side) * side + wrap(r, side)]!
        if (patch.col === c && patch.row === r) continue
        Object.assign(patch, { col: c, row: r, tried: 0, count: 0, roads: this.meadow.roadsAround(c * CELL, r * CELL, CELL) })
      }
    }
  }

  private plant(patch: Patch, tries: number): void {
    const { col, row, mesh, roads } = patch
    const { tries: TRIES, layer: { cell: CELL } } = this
    const { spot, look } = mesh.geometry.attributes as Record<'spot' | 'look', InstancedBufferAttribute>
    const first = patch.count
    const end = Math.min(TRIES, patch.tried + tries)
    for (let i = patch.tried; i < end; i++) {
      const luck = (salt: number) => chanceAt(col * 4096 + i, row, salt + 20)
      if (luck(6) > this.density) continue
      const [x, z] = [(col + luck(0)) * CELL, (row + luck(1)) * CELL]
      const tuft = this.meadow.growAt(x, z, roads, [luck(2), luck(3), luck(4)])
      if (!tuft) continue
      const at = 4 * patch.count++
      spot.array.set([x, tuft.y, z, tuft.height], at)
      look.array.set([KINDS.indexOf(tuft.blade) * 32, 255 * luck(5), (255 * i) / TRIES, 0], at)
      if (patch.count === 1) mesh.geometry.boundingSphere!.set(new Vector3((col + 0.5) * CELL, tuft.y, (row + 0.5) * CELL), CELL)
    }
    patch.tried = end
    if (patch.count === first) return
    const { center } = mesh.geometry.boundingSphere!
    for (let i = first; i < patch.count; i++) mesh.geometry.boundingSphere!.radius = Math.max(mesh.geometry.boundingSphere!.radius, CELL * 0.75 + Math.abs(spot.array[4 * i + 1]! - center.y) + 2)
    for (const buffer of [spot, look]) {
      buffer.addUpdateRange(4 * first, 4 * (patch.count - first))
      buffer.needsUpdate = true
    }
  }

  private createMaterial(): MeshLambertMaterial {
    const { spread, widen, triangles } = this.layer
    const { blades, flattened, sasa, fern, plume } = grassSettings
    const { grass, dryGrass, contrast } = groundSettings
    const material = new MeshLambertMaterial({ side: DoubleSide, dithering: true })
    const list = KINDS.map((id) => `vec4(${[blades[id].width, blades[id].spread * spread, blades[id].lean, blades[id].plume].map((n) => n.toFixed(3)).join(', ')})`).join(', ')
    const colors = Object.fromEntries(Object.entries({ grass, dryGrass, sasa, fern, plume }).map(([name, color]) => [name, { value: new Color(color) }]))
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, groundWeather, colors, { noise: { value: sharedNoiseTexture() } })
      shader.vertexShader = `
        attribute vec4 spot, look;
        uniform sampler2D noise;
        uniform vec3 sway, bloom, grass, dryGrass, sasa, fern, plume;
        uniform vec4 mildGround, coldGround;
        uniform vec2 freezing;
        varying vec3 vTint;
        const vec4 KINDS[${KINDS.length}] = vec4[](${list});
        float keptAt(float gone) { return gone < ${FULL} ? 1.2 : ${LEAST} + (1.2 - ${LEAST}) * (1.0 - gone) / (1.0 - ${FULL}); }
        ${shader.vertexShader}`
        .replace('#include <beginnormal_vertex>', `
          int kind = int(look.x * 255.0 / 32.0 + 0.5);
          vec4 form = KINDS[kind];
          bool isLeafy = kind > 3;
          vec3 eye = normalize(cameraPosition - spot.xyz);
          // Mostly the light of the ground: the grass melts into it further away.
          vec3 objectNormal = normalize(vec3(0.35 * eye.x, 1.0, 0.35 * eye.z));`)
        .replace('#include <begin_vertex>', `
          float side = position.x, up = position.y, blade = position.z;
          vec2 luck = fract(look.yz * vec2(17.3, 9.7) + blade * vec2(0.618, 0.382));
          float turn = 6.2832 * look.y + blade * 2.4;
          vec2 out_ = vec2(cos(turn), sin(turn));
          float snow = mix(mildGround.z, coldGround.z, smoothstep(freezing.x, freezing.y, spot.y));
          // Far away, fewer and fewer: each goes down into the ground at its own distance.
          float away = distance(cameraPosition.xz, spot.xz);
          float gone = away / ${this.reach.toFixed(1)};
          float tall = spot.w * (0.65 + 0.35 * luck.x) * smoothstep(0.0, 0.15, keptAt(gone) - look.z) * (1.0 - smoothstep(0.7, 1.0, gone));
          tall = max(0.0, tall - 0.22 * snow) * mix(1.0, ${flattened.toFixed(2)}, look.w);
          // Further, wider blades: they stay thicker than a dot of the screen.
          float wide = form.x * (1.0 + ${widen.toFixed(3)} * away) * step(0.02, tall);
          bool isPlume = form.w > 0.0 && blade < 2.5;
          if (${triangles === 1}) wide *= isLeafy ? 0.6 : 1.0;
          else if (isLeafy) wide *= up < 0.25 ? 0.35 : 1.6 * (1.15 - up);
          else if (isPlume) wide *= up > 0.4 ? 1.7 * (1.1 - up) : 0.45;
          else wide *= 1.0 - 0.45 * up;
          float lean = form.z * (0.5 + luck.y) * (isPlume ? 0.45 : 1.0);
          vec2 wind = sway.xy * (0.35 + 0.65 * sin(sway.z * 2.2 + 0.35 * dot(spot.xz, vec2(0.8, 0.6)) + 1.5 * look.z)) * min(0.5, spot.w) * 0.9;
          vec3 transformed = spot.xyz;
          transformed.xz += out_ * (form.y * (0.3 + 0.7 * luck.x) * min(1.0, 8.0 * tall) + lean * tall * up * up) + wind * up * up;
          transformed.y += tall * (up - 0.3 * lean * up * up) - 0.02;
          vec2 across = normalize(vec2(eye.z, -eye.x) + 0.6 * out_);
          transformed.xz += across * side * wide * 0.5;
          vec4 broad = textureLod(noise, spot.xz / 190.0, 0.0), near = textureLod(noise, spot.zx / 23.0, 0.0);
          vTint = mix(grass, dryGrass, smoothstep(0.35, 0.75, broad.r + 0.5 * (near.r - 0.5))) * bloom;
          if (isLeafy) vTint = (kind == 4 ? sasa : fern) * mix(vec3(1.0), bloom, kind == 4 ? 0.3 : 0.9);
          vTint *= (1.0 + ${contrast.toFixed(2)} * (broad.g + near.b - 1.0)) * (0.85 + 0.35 * luck.y);
          // Dark at the foot, light at the tip.
          vTint *= mix(1.0, mix(0.62, 1.5, up), min(1.0, spot.w * 5.0) * (1.0 - smoothstep(0.5, 1.0, gone)));
          if (isPlume && up > 0.4) vTint = mix(vTint, plume, up > 0.9 ? 0.9 : 0.45);
          vTint = mix(vTint, vec3(${snowSettings.color.join(', ')}), 0.6 * snow * up);`)
      shader.fragmentShader = `varying vec3 vTint;\n${shader.fragmentShader}`
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vTint;')
    }
    material.customProgramCacheKey = () => `grass ${triangles}`
    return material
  }
}

/** Share of the tufts that are drawn at a distance, 1 being the last. The shader has the same line, that ends the last tufts more softly. */
export const keptAt = (gone: number) => (gone >= 1 ? 0 : Math.min(1, gone < FULL ? 1 : LEAST + ((1.2 - LEAST) * (1 - gone)) / (1 - FULL)))

const wrap = (value: number, size: number) => ((value % size) + size) % size

/** Each blade: two dots at its foot, one at its tip, and two in the middle if it bends. x: side, y: height, z: its number. */
function createTuft({ blades, triangles }: GrassLayer): { position: BufferAttribute; index: BufferAttribute } {
  const bends = triangles === 3
  const points = Array.from({ length: blades }, (_, i) => [-1, 0, i, 1, 0, i, ...(bends ? [-1, 0.5, i, 1, 0.5, i] : []), 0, 1, i]).flat()
  const index = Array.from({ length: blades }, (_, i) => (bends ? [0, 1, 2, 1, 3, 2, 2, 3, 4].map((k) => 5 * i + k) : [0, 1, 2].map((k) => 3 * i + k))).flat()
  return { position: new BufferAttribute(Float32Array.from(points), 3), index: new BufferAttribute(Uint16Array.from(index), 1) }
}
