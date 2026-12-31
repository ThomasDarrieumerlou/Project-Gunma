import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Matrix4,
  MeshLambertMaterial,
  PointLight,
  Points,
  PointsMaterial,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { shineAtNight, type NightLight } from '../lighting/Lighting'
import type { PolePart, Poles } from '../poles/Poles'
import type { Track } from '../track'
import { scatter } from './instances'

const HEIGHT = 7
const ARM = 1.8 // towards the road
const COLOR = 0xffe0b0

/** How the lamps light the road. Only the closest ones do, the others just shine. */
const LIGHT = {
  intensity: 260,
  reach: 32, // metres lit around a lamp
  ahead: 20, // metres in front of the car, where the driver looks
  /** Metres from that spot: a lamp starts lighting here, and is at its full power there. */
  from: 150,
  full: 90,
}

/** Each lamp stands on the ground, its arm (x) over the road. */
export const placeLamps = (tracks: Track[]): Matrix4[] =>
  tracks.flatMap((track) =>
    track.lamps.map(({ at, side }) => {
      const [dirX, dirZ] = track.directionAt(at)
      const inwards = new Vector3(dirZ * side, 0, -dirX * side)
      const up = new Vector3(0, 1, 0)
      return new Matrix4().makeBasis(inwards, up, inwards.clone().cross(up)).setPosition(...track.standAt(at, side))
    }),
  )

/** Posts and lanterns, and what each lamp is made of. */
export function createLamps(tracks: Track[]): { root: Group; parts: PolePart[][] } {
  const group = new Group()
  const places = placeLamps(tracks)
  const steel = new MeshLambertMaterial({ color: 0x70767a, dithering: true })
  const glass = shineAtNight(new MeshLambertMaterial({ color: COLOR, emissive: COLOR, emissiveIntensity: 3 }))
  const out = new MeshLambertMaterial({ color: 0x24262a, dithering: true })
  const parts: PolePart[][] = places.map(() => [])
  const post = mergeGeometries([
    new CylinderGeometry(0.06, 0.1, HEIGHT + 1, 8).translate(0, (HEIGHT - 1) / 2, 0),
    new BoxGeometry(ARM, 0.07, 0.07).translate(ARM / 2, HEIGHT, 0),
  ])
  const lantern = new BoxGeometry(0.6, 0.1, 0.25).translate(ARM, HEIGHT - 0.06, 0)
  for (const [geometry, material] of [[post, steel], [lantern, glass]] as const) {
    const { meshes, parts: placed } = scatter(geometry, material, places)
    placed.forEach((part, i) => parts[i]!.push(geometry === lantern ? { ...part, out } : part))
    group.add(...meshes)
  }
  return { root: group, parts }
}

/**
 * The light of the street lamps: a few real lights that move to the lamps closest to the car, and a halo on each lamp.
 * They follow the lamps that a car bent, and leave the broken ones.
 */
export class StreetLights implements NightLight {
  readonly root = new Group()
  private lamps: Vector3[] = []
  private readonly count: number
  private readonly lights: PointLight[]
  private readonly halos: Points<BufferGeometry, PointsMaterial>
  private night = 1
  private revision = -1

  constructor(
    tracks: Track[],
    private readonly poles: Poles,
    /** Real lights: each one costs on every pixel. */
    lights: number,
    /** Lights that no pole holds: those of the petrol stations. */
    private readonly fixed: Vector3[] = [],
  ) {
    this.count = tracks.reduce((sum, { lamps }) => sum + lamps.length, 0)
    this.lights = Array.from({ length: Math.min(lights, this.count + fixed.length) }, () => new PointLight(COLOR, 0, LIGHT.reach, 1.8))
    this.halos = this.createHalos()
    this.halos.frustumCulled = false // they move
    this.root.add(...this.lights, this.halos)
    this.follow()
  }

  setNight(level: number): void {
    this.night = level
    this.halos.material.opacity = level
    this.halos.visible = level > 0
    // At once, as the headlights: a single picture with these and without those would need shaders of its own.
    if (!level) this.setLit(false)
  }

  /**
   * By day or far from any lamp, the lights leave the scene: even dark, they slow it down. They all come and go together: each number of
   * lights needs its own shaders.
   */
  setLit(isLit: boolean): void {
    for (const light of this.lights) light.visible = isLit
  }

  /** `heading`: radians, 0 is north, positive turns left. */
  update(car: Vector3, heading: number): void {
    if (this.revision !== this.poles.revision) this.follow()
    const x = car.x - Math.sin(heading) * LIGHT.ahead
    const z = car.z - Math.cos(heading) * LIGHT.ahead
    const closest = this.lamps
      .map((lamp) => ({ lamp, distance: Math.hypot(lamp.x - x, lamp.z - z) }))
      .filter(({ distance }) => distance < LIGHT.from)
      .sort((a, b) => a.distance - b.distance)
    this.setLit(closest.length > 0 && this.night > 0)
    // The next lamp in line takes over from the last lit one: both are dark at that moment.
    const next = closest[this.lights.length]?.distance ?? LIGHT.from
    const full = Math.min(LIGHT.full, next * 0.7)
    this.lights.forEach((light, i) => {
      const near = closest[i]
      light.intensity = near ? this.night * LIGHT.intensity * (1 - MathUtils.smoothstep(near.distance, full, next)) : 0
      if (near) light.position.copy(near.lamp)
    })
  }

  /** Finds the lanterns that still shine, where they are now. */
  private follow(): void {
    this.revision = this.poles.revision
    const lantern = new Vector3(ARM, HEIGHT - 0.15, 0)
    const shining = Array.from({ length: this.count }, (_, i) => i).filter((i) => !this.poles.isOut('lamp', i))
    this.lamps = [...shining.map((i) => this.poles.spotOf('lamp', i, lantern)), ...this.fixed]
    const { geometry } = this.halos
    const position = geometry.getAttribute('position')
    this.lamps.forEach(({ x, y, z }, i) => position.setXYZ(i, x, y, z))
    position.needsUpdate = true
    geometry.setDrawRange(0, this.lamps.length)
  }

  private createHalos(): Points<BufferGeometry, PointsMaterial> {
    const size = 64
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    const glow = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.8)')
    glow.addColorStop(0.2, 'rgba(255, 255, 255, 0.25)')
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, size, size)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(3 * (this.count + this.fixed.length)), 3))
    const map = new CanvasTexture(canvas)
    return new Points(geometry, new PointsMaterial({ map, color: COLOR, size: 3, transparent: true, depthWrite: false, blending: AdditiveBlending }))
  }
}
