import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh,
  LineBasicMaterial, LineSegments, MathUtils, Matrix4, Mesh, MeshLambertMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Sights } from '../track'
import { buildAll, type Plan, squareOf } from './plots'
import { holdSnow, noiseAt } from './surfaces'
import { groundSettings } from './surfaceSettings'
import { scatter } from './instances'
import type { Terrain } from './terrain'

/** Looks of what stands around the roads. Metres, and shares of the height of a pylon. */
export const sightSettings = {
  pylon: {
    color: 0x8b9296,
    /** Half widths at the foot and at the top. */
    legs: [0.09, 0.012],
    /** Height of each pair of arms, and how far they go. */
    arms: [[0.7, 0.13], [0.8, 0.15], [0.9, 0.12]],
    beam: 0.0035,
  },
  /** `sag`: how low a cable hangs, for a metre between two pylons. */
  cable: { color: 0x2b2f33, sag: 0.03 },
  gate: { red: 0xb53a26, cap: 0x26262a, stone: 0x8a8880, height: [3.4, 7.5] },
  /** Of the water: metres per second. */
  fall: { color: 0xdfeaf0, speed: 7 },
  /** Size of a rock, smallest and largest, and the share of it in the ground. */
  rock: { size: [2.5, 6], buried: 0.35 },
}

const CABLE_PIECES = 10
const BURIED = 1 // metres of the feet of a pylon: far from the roads, the ground is only known every 16 m

/** A thin beam between two spots, open at both ends. */
function beam(from: Vector3, to: Vector3, radius: number): BufferGeometry {
  const way = to.clone().sub(from)
  return new CylinderGeometry(radius, radius, way.length(), 3, 1, true)
    .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.normalize()))
    .translate(...from.clone().add(to).multiplyScalar(0.5).toArray())
}

/** A lattice tower one metre high, its arms along x. */
function createPylon(): BufferGeometry {
  const { legs: [foot, top], arms, beam: radius } = sightSettings.pylon
  const at = (x: number, height: number, z: number) => new Vector3(x, height, z)
  const halfAt = (height: number) => MathUtils.lerp(foot!, top!, Math.min(1, height / 0.68))
  const levels = [0, 0.2, 0.36, 0.48, 0.58, 0.68, 0.82, 0.97]
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const
  const corner = (k: number, height: number) => {
    const [x, z] = corners[k % 4]!
    return at(x * halfAt(height), height, z * halfAt(height))
  }
  return mergeGeometries([
    ...levels.slice(1).flatMap((height, i) => corners.flatMap((_, k) => [
      beam(corner(k, levels[i]!), corner(k, height), radius),
      beam(corner(k, levels[i]!), corner(k + 1, height), radius * 0.7),
      ...(height < 0.7 ? [beam(corner(k + 1, levels[i]!), corner(k, height), radius * 0.7)] : []),
    ])),
    ...arms.flatMap(([height, reach]) => [-1, 1].flatMap((side) => [
      ...[-1, 1].map((z) => beam(at(side * top!, height!, z * top!), at(side * reach!, height!, 0), radius * 0.8)),
      beam(at(side * top!, height! + 0.035, 0), at(side * reach!, height!, 0), radius * 0.8),
    ])),
  ])
}

/** Pylons and their cables. */
export function createPylons({ pylons, spans }: Pick<Sights, 'pylons' | 'spans'>, terrain: Terrain): Group {
  const { pylon, cable } = sightSettings
  const group = new Group()
  if (!pylons.length) return group
  const places = pylons.map(({ at: [x, z], angle, height }) =>
    new Matrix4().makeRotationY(Math.PI / 2 - angle).scale(new Vector3(height, height, height)).setPosition(x, terrain.heightAt(x, z) - BURIED, z))
  group.add(...scatter(createPylon(), new MeshLambertMaterial({ color: pylon.color, dithering: true }), places).meshes)

  // From the end of each arm to the same one of the next pylon, and from top to top.
  const hooks = [...pylon.arms.flatMap(([height, reach]) => [-1, 1].map((side) => new Vector3(side * reach!, height! - 0.02, 0))), new Vector3(0, 0.97, 0)]
  const positions: number[] = []
  for (const [from, to] of spans) {
    const [a, b] = [places[from]!, places[to]!]
    const isTurned = Math.cos(pylons[from]!.angle - pylons[to]!.angle) < 0
    for (const hook of hooks) {
      const start = hook.clone().applyMatrix4(a)
      const end = hook.clone().multiply(new Vector3(isTurned ? -1 : 1, 1, 1)).applyMatrix4(b)
      const sag = cable.sag * start.distanceTo(end)
      const spots = Array.from({ length: CABLE_PIECES + 1 }, (_, k) => {
        const t = k / CABLE_PIECES
        const spot = start.clone().lerp(end, t)
        return spot.setY(spot.y - 4 * sag * t * (1 - t))
      })
      spots.slice(1).forEach((spot, k) => positions.push(...spots[k]!, ...spot))
    }
  }
  if (positions.length) {
    group.add(new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3)), new LineBasicMaterial({ color: cable.color })))
  }
  return group
}

/** Torii. A car cannot go through their pillars. */
export const createGates = (gates: Sights['gates'], terrain: Terrain): Group => buildAll(planGates(gates, terrain))

export function planGates(gates: Sights['gates'], terrain: Terrain): Plan {
  const { red, cap, stone, height: [least, most] } = sightSettings.gate
  const material = holdSnow(new MeshLambertMaterial({ vertexColors: true, dithering: true }), [0.35, 0.75], 0.9)
  const create = ({ at: [x, z], angle, width, isStone }: Sights['gates'][number]) => {
    const height = MathUtils.clamp(width * 1.02, least!, most!)
    const radius = Math.max(0.12, width * 0.045)
    const place = new Matrix4().makeRotationY(Math.PI / 2 - angle).setPosition(x, 0, z)
    const feet = [-1, 1].map((side) => {
      const foot = new Vector3((side * width) / 2, 0, 0).applyMatrix4(place)
      return terrain.heightAt(foot.x, foot.z)
    })
    const ground = Math.max(...feet)
    const paint = (geometry: BufferGeometry, color: number) => {
      const { r, g, b } = new Color(isStone ? stone : color)
      const { count } = geometry.getAttribute('position')
      return geometry.setAttribute('color', new Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3))
    }
    const lintel = new BoxGeometry(width * 1.45, radius * 1.9, radius * 2.6, 8)
    const position = lintel.getAttribute('position') as BufferAttribute
    for (let i = 0; i < position.count; i++) position.setY(i, position.getY(i) + radius * 1.4 * (position.getX(i) / (width * 0.72)) ** 2) // its ends rise
    const geometry = mergeGeometries([
      ...feet.map((foot, i) => {
        const tall = height + ground - foot + 2 // well into the ground: next to a road, it is drawn lower than the terrain
        return paint(new CylinderGeometry(radius * 0.9, radius, tall, 10).translate(((i ? 1 : -1) * width) / 2, height - tall / 2, 0), red)
      }),
      paint(new BoxGeometry(width * 1.2, radius * 1.5, radius * 1.1).translate(0, height * 0.78, 0), red),
      paint(new BoxGeometry(radius * 1.2, height * 0.16, radius * 0.9).translate(0, height * 0.88, 0), red),
      paint(new BoxGeometry(width * 1.3, radius * 1.4, radius * 2).translate(0, height, 0), red),
      paint(lintel.translate(0, height + radius * 1.6, 0), cap),
    ])
    geometry.computeVertexNormals()
    const mesh = new Mesh(geometry, material)
    mesh.applyMatrix4(place.setPosition(x, ground, z))
    mesh.userData.solid = 'wall'
    return mesh
  }
  const plots = gates.map((gate) => ({ x: gate.at[0], z: gate.at[1], build: () => [create(gate)] }))
  return plots.length ? { plots, materials: [material] } : { plots }
}

/** Vertical streaks of water, repeating both ways. */
function drawWater(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 256
  const pen = canvas.getContext('2d')!
  const pixels = pen.createImageData(64, 256)
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 64; x++) {
      const streak = noiseAt(x / 64, y / 256 / 8) * 0.75 + noiseAt(x / 16, y / 64) * 0.5
      const edge = Math.min(1, Math.min(x, 63 - x) / 14)
      pixels.data.set([255, 255, 255, 255 * edge * MathUtils.smoothstep(streak, 0.3, 0.75)], 4 * (64 * y + x))
    }
  }
  pen.putImageData(pixels, 0, 0)
  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  return texture
}

/** Water that runs down the rock. */
export function planFalls(falls: Sights['falls'], terrain: Terrain): Plan {
  const { color, speed } = sightSettings.fall
  if (!falls.length) return { plots: [] }
  const map = drawWater()
  const material = new MeshLambertMaterial({ map, color, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, dithering: true })
  const LENGTH = 12 // metres of water per picture
  const create = ({ points, width }: Sights['falls'][number]) => {
    const [positions, uvs, indices]: [number[], number[], number[]] = [[], [], []]
    let along = 0
    points.forEach(([x, y, z], i) => {
      const [before, after] = [points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!]
      const [dx, dz] = [after[0] - before[0], after[2] - before[2]]
      const size = Math.hypot(dx, dz) || 1
      if (i) along += Math.hypot(x - before[0], y - before[1], z - before[2])
      ;[-1, 0, 1].forEach((share, k) => {
        const [px, pz] = [x - (dz / size) * share * (width / 2), z + (dx / size) * share * (width / 2)]
        positions.push(px, terrain.heightAt(px, pz) + (share ? 0.15 : 0.5), pz)
        uvs.push(k / 2, -along / LENGTH)
      })
      if (!i) return
      const at = 3 * i
      for (const k of [0, 1]) indices.push(at - 3 + k, at - 2 + k, at + k, at + k, at - 2 + k, at + 1 + k)
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const mesh = new Mesh(geometry, material)
    mesh.onBeforeRender = () => map.offset.setY(((performance.now() / 1000) * speed / LENGTH) % 1) // nothing to do while none is in view
    return mesh
  }
  return { plots: falls.map((fall) => ({ x: fall.points[0]![0], z: fall.points[0]![2], build: () => [create(fall)] })), materials: [material] }
}

/** Rocks half buried along the cliffs of the official map, which the grid of the terrain rounds off. */
export const createRocks = (cliffs: Sights['cliffs'], terrain: Terrain): Group => buildAll(planRocks(cliffs, terrain))

export function planRocks(cliffs: Sights['cliffs'], terrain: Terrain): Plan {
  const { size: [least, most], buried } = sightSettings.rock
  const shape = new IcosahedronGeometry(1, 1)
  const position = shape.getAttribute('position') as BufferAttribute
  const spot = new Vector3()
  for (let i = 0; i < position.count; i++) {
    spot.fromBufferAttribute(position, i)
    const dent = 0.72 + 0.5 * noiseAt(spot.x * 0.21 + spot.y * 0.13 + 1, spot.z * 0.21 - spot.y * 0.17 + 1)
    position.setXYZ(i, spot.x * dent, spot.y * dent, spot.z * dent)
  }
  shape.computeVertexNormals()
  const material = holdSnow(new MeshLambertMaterial({ color: groundSettings.rock, flatShading: true, dithering: true }), [0.35, 0.75], 0.9)
  const up = new Vector3(0, 1, 0)
  const place = ([x, z, angle]: Sights['cliffs'][number]) => {
    const [a, b, c] = [0, 0.31, 0.67].map((shift) => noiseAt(x / 37 + shift, z / 41 - shift)) as [number, number, number]
    const size = MathUtils.lerp(least!, most!, a)
    return new Matrix4().compose(
      new Vector3(x, terrain.heightAt(x, z) + size * (0.5 - buried) - 1, z),
      new Quaternion().setFromAxisAngle(up, -angle + (b - 0.5) * 1.2),
      new Vector3(size * (0.8 + 0.5 * c), size * (1 + 0.8 * b), size * 0.6),
    )
  }
  const plots = [...Map.groupBy(cliffs, ([x, z]) => squareOf(x, z).join()).values()].map((close) => ({
    x: close[0]![0],
    z: close[0]![1],
    build: () => {
      const mesh = new InstancedMesh(shape, material, close.length)
      close.forEach((cliff, i) => mesh.setMatrixAt(i, place(cliff)))
      return [mesh]
    },
  }))
  return plots.length ? { plots, instanced: [material] } : { plots }
}
