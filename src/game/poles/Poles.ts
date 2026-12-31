import type JoltModule from 'jolt-physics'
import { BufferAttribute, Group, Matrix4, Mesh, Vector3, type BufferGeometry, type InstancedMesh, type Material } from 'three'
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js'
import type { World } from '../physics/World'
import type { Ram, Yielding } from '../physics/yielding'
import { placeDelineators } from '../scenery/delineators'
import { placeGuides } from '../scenery/guides'
import { placeLamps } from '../scenery/lamps'
import { placeMirrors } from '../scenery/mirrors'
import { placeSigns } from '../scenery/signs'
import type { Guide, Track } from '../track'
import { poleSettings, type PoleKind, type PoleSettings } from './settings'

const BUMPER = 0.55 // metres above the ground, where a car pushes
const LAID = 1.48 // radians: nearly flat
const SPEED = 25 // per second: how fast the drawing follows the push
const FACET = 0.35 // metres: longest edge of a bent pole
const CUTS = 12

/** A piece of a pole as drawn while it stands: one instance among many. */
export interface PolePart {
  mesh: InstancedMesh
  index: number
  /** Takes the place of its material once the light is out. */
  out?: Material
}

interface Pole {
  kind: PoleKind
  /** Of its foot, y up. */
  place: Matrix4
  foot: Vector3
  /** How far a car pushed it, at the height of a bumper. */
  pushed: Vector3
  /** Radians, as drawn. */
  lean: number
  isDown: boolean
  body: JoltModule.BodyID | null
  parts: PolePart[]
  /** Its own meshes, once bent. */
  bent: { mesh: Mesh<BufferGeometry>; rest: Float32Array; part: PolePart; standing: Matrix4 }[]
}

/** Every road sign, direction sign, street lamp, delineator and mirror: how it stops a car, and how it bends. */
export class Poles implements Yielding {
  readonly root = new Group()
  /** Goes up each time a pole moves. */
  revision = 0
  private readonly poles: Pole[] = []
  private readonly moving = new Set<Pole>()
  private readonly damaged = new Set<Pole>()
  /** Pieces cut finely enough to curve, one of each kind. */
  private readonly cuts = new Map<string, BufferGeometry>()

  constructor(
    private readonly world: World,
    tracks: Track[],
    guides: Guide[] = [],
    private readonly settings: Record<PoleKind, PoleSettings> = poleSettings,
  ) {
    for (const [kind, places] of [['sign', placeSigns(tracks)], ['guide', placeGuides(tracks, guides)], ['lamp', placeLamps(tracks)], ['delineator', placeDelineators(tracks)], ['mirror', placeMirrors(tracks)]] as const) {
      for (const place of places) {
        const foot = new Vector3().setFromMatrixPosition(place)
        const body = world.addPole(settings[kind].radius, foot, this.poles.length)
        this.poles.push({ kind, place, foot, pushed: new Vector3(), lean: 0, isDown: false, body, parts: [], bent: [] })
      }
    }
  }

  /** Tells what each pole of a kind is made of, in the order of the roads. Gets everything ready: no pause at the first crash. */
  dress(kind: PoleKind, parts: PolePart[][]): void {
    this.of(kind).forEach((pole, i) => {
      pole.parts = parts[i]!
      for (const part of pole.parts) this.cut(part, pole)
    })
    // They show nothing, but their shaders are compiled with the others: those depend on the shape too.
    const samples = new Map(parts.flat().flatMap(({ mesh, out }) => [mesh.material as Material, ...(out ? [out] : [])].map((material) => [material, mesh.geometry] as const)))
    for (const [material, geometry] of samples) {
      const sample = new Mesh(geometry, material)
      sample.visible = false
      this.root.add(sample)
    }
  }

  holds(speed: number, id: number): boolean {
    return speed < this.settings[this.poles[id]!.kind].holds
  }

  hit({ id, normal, velocity, mass, dt }: Ram): Vector3 | null {
    const pole = this.poles[id]!
    const { force, liesDown } = this.settings[pole.kind]
    const speed = Math.max(0, -velocity.dot(normal))
    pole.pushed.addScaledVector(normal, -speed * dt)
    this.moving.add(pole)
    this.damaged.add(pole)
    if (pole.pushed.length() >= liesDown) {
      pole.isDown = true
      if (pole.body) this.world.remove(pole.body)
      pole.body = null
    } else if (pole.body) this.world.movePole(pole.body, pole.foot.clone().add(pole.pushed))
    return normal.clone().multiplyScalar(Math.min(force * dt, mass * speed))
  }

  /** Whether the light of a pole is broken. */
  isOut(kind: PoleKind, index: number): boolean {
    return this.isDark(this.of(kind)[index]!)
  }

  /** Radians between a pole and the vertical. */
  leanOf(kind: PoleKind, index: number): number {
    return this.of(kind)[index]!.lean
  }

  /** Where a spot of a standing pole is now. Given from its foot, answered in the world. */
  spotOf(kind: PoleKind, index: number, spot: Vector3): Vector3 {
    const pole = this.of(kind)[index]!
    return this.bend(pole, this.directionOf(pole), spot.clone()).applyMatrix4(pole.place)
  }

  /** Straight again, everywhere. */
  repair(): void {
    for (const pole of this.damaged) {
      if (pole.body) this.world.movePole(pole.body, pole.foot)
      else pole.body = this.world.addPole(this.settings[pole.kind].radius, pole.foot, this.poles.indexOf(pole))
      pole.pushed.set(0, 0, 0)
      pole.lean = 0
      pole.isDown = false
      for (const { mesh, part, standing } of pole.bent.splice(0)) {
        mesh.removeFromParent()
        mesh.geometry.dispose()
        part.mesh.setMatrixAt(part.index, standing)
        part.mesh.instanceMatrix.needsUpdate = true
      }
      this.revision++
    }
    this.damaged.clear()
    this.moving.clear()
  }

  /** Bends the drawing of the poles that were hit. */
  update(delta: number): void {
    for (const pole of this.moving) {
      const target = pole.isDown ? LAID : Math.atan(pole.pushed.length() / BUMPER)
      pole.lean += (target - pole.lean) * (1 - Math.exp(-SPEED * delta))
      if (Math.abs(target - pole.lean) < 0.002) {
        pole.lean = target
        this.moving.delete(pole)
      }
      this.draw(pole)
      this.revision++
    }
  }

  private of(kind: PoleKind): Pole[] {
    return this.poles.filter((pole) => pole.kind === kind)
  }

  private isDark({ kind, pushed, isDown }: Pole): boolean {
    const { goesOut } = this.settings[kind]
    return pushed.length() >= goesOut || (isDown && goesOut < Infinity)
  }

  /** Unit horizontal direction it leans to, from its foot. */
  private directionOf({ pushed, place }: Pole): Vector3 {
    return pushed.clone().transformDirection(place.clone().invert())
  }

  /** The foot curves along a circle, what is above goes straight on. */
  private bend({ kind, lean }: Pole, way: Vector3, spot: Vector3): Vector3 {
    const { curve } = this.settings[kind]
    const { y } = spot
    if (lean < 1e-4 || y <= 0) return spot
    const angle = lean * Math.min(1, y / curve)
    const radius = curve / lean
    const straight = Math.max(0, y - curve)
    const outwards = spot.x * way.x + spot.z * way.z
    const out = radius * (1 - Math.cos(angle)) + straight * Math.sin(angle) + outwards * Math.cos(angle)
    const up = radius * Math.sin(angle) + straight * Math.cos(angle) - outwards * Math.sin(angle)
    return spot.addScaledVector(way, out - outwards).setY(up)
  }

  private draw(pole: Pole): void {
    if (!pole.bent.length) for (const part of pole.parts) pole.bent.push(this.takeOut(part, pole))
    const way = this.directionOf(pole)
    const spot = new Vector3()
    for (const { mesh, rest, part } of pole.bent) {
      const position = mesh.geometry.getAttribute('position') as BufferAttribute
      for (let i = 0; i < position.count; i++) {
        this.bend(pole, way, spot.fromArray(rest, 3 * i))
        position.setXYZ(i, spot.x, spot.y, spot.z)
      }
      position.needsUpdate = true
      mesh.geometry.computeVertexNormals()
      mesh.geometry.computeBoundingSphere()
      if (part.out && this.isDark(pole)) mesh.material = part.out
    }
  }

  /** The piece as it stands on its pole. */
  private cut({ mesh, index }: PolePart, { place }: Pole): BufferGeometry {
    const onPole = new Matrix4()
    mesh.getMatrixAt(index, onPole)
    onPole.premultiply(place.clone().invert())
    const key = [mesh.geometry.uuid, ...onPole.elements.map((value) => Math.round(value * 1000) || 0)].join()
    let geometry = this.cuts.get(key)
    if (!geometry) {
      const whole = mesh.geometry.clone().applyMatrix4(onPole)
      this.cuts.set(key, (geometry = new TessellateModifier(FACET, CUTS).modify(whole)))
    }
    return geometry
  }

  /** Replaces an instance by a mesh of its own. */
  private takeOut(part: PolePart, pole: Pole): Pole['bent'][number] {
    const standing = new Matrix4()
    part.mesh.getMatrixAt(part.index, standing)
    const geometry = this.cut(part, pole).clone()
    const mesh = new Mesh(geometry, part.mesh.material as Material)
    mesh.applyMatrix4(pole.place)
    this.root.add(mesh)
    part.mesh.setMatrixAt(part.index, new Matrix4().makeScale(0, 0, 0))
    part.mesh.instanceMatrix.needsUpdate = true
    return { mesh, rest: Float32Array.from(geometry.getAttribute('position').array), part, standing }
  }
}
