import { BufferAttribute, BufferGeometry, Color, NormalBlending, Points, ShaderMaterial, Vector3 } from 'three'
import type { Car } from '../car'
import type { NightLight } from '../lighting/Lighting'
import { WHEELS } from '../physics/chassis'
import { SOILS } from '../roadsides'
import { groundWeather } from '../scenery/surfaces'
import type { Weather } from '../weather/Weather'

/** Water that the rear wheels lift from a wet road. `rate` and `speed` as below. */
export const spraySettings = { color: 0xaeb8c0, rate: 60, speed: [9, 40], follow: 0.8, opacity: 0.45 }

/** Powder that they lift from the snow. */
export const powderSettings = { color: 0xe6edf5, rate: 60, speed: [5, 28], follow: 0.65, opacity: 0.5 }

/** Dead leaves that the car draws up from the road. They tumble, then fall. `size` in metres, `life` as a share of the one of a puff. */
export const leafSettings = { rate: 34, speed: [6, 28], follow: 0.45, opacity: 1, size: 0.075, fall: 2.6 }

/** Rubber that burns under the sliding wheels, on a dry road. `life` in seconds, `size` as a share of the one of a puff. */
export const smokeSettings = { color: 0xd9dde0, rate: 48, follow: 0.3, rise: 0.8, opacity: 1, life: 1.1, size: 1.6 }

/** How much more water a full slide lifts from a wet road. */
const SLIDE_SPRAY = 0.9

export const dustSettings = {
  /** Puffs per second and per rear wheel at full speed, on the dustiest soil. */
  rate: 45,
  /** m/s: from where dust rises, and where it is at its most. */
  speed: [4, 22],
  /** Seconds a puff lasts. */
  life: 0.9,
  /** Metres across, when it leaves the wheel and at its end. */
  size: [0.25, 1.6],
  /** Share of the speed of the car that a puff keeps, and m/s upwards. */
  follow: 0.6,
  rise: 0.9,
  opacity: 0.5,
  /** Share of its brightness left at night. */
  night: 0.05,
}

const REAR = WHEELS.flatMap(({ end }, wheel) => (end < 0 ? [] : [wheel]))
const COUNT = 420
const NEAR = [0.6, 2.2] // metres from the camera: closer, a puff would hide the road

interface Puff {
  color: Color
  thickness: number
  follow: number
  rise: number
  /** Seconds. */
  life?: number
  /** Share of the size of the dust. */
  size?: number
  isLeaf?: boolean
}

/** What the rear wheels throw up: dust beside the road, smoke in a slide, water on a wet road, powder on snow, and dead leaves. */
export class Dust implements NightLight {
  readonly points: Points<BufferGeometry, ShaderMaterial>
  private readonly positions = new BufferAttribute(new Float32Array(COUNT * 3), 3)
  private readonly colors = new BufferAttribute(new Float32Array(COUNT * 3), 3)
  /** Share of its life each puff has spent, 1 when it is gone, how thick it is, 1 for a leaf, and how big it is. */
  private readonly states = new BufferAttribute(new Float32Array(COUNT * 4).fill(1), 4)
  private readonly lives = new Float32Array(COUNT).fill(1)
  private readonly speeds = Array.from({ length: COUNT }, () => new Vector3())
  private readonly uniforms = { light: { value: 1 }, scale: { value: 1 }, size: { value: dustSettings.size }, opacity: { value: dustSettings.opacity } }
  private next = 0
  private due = 0
  private leavesDue = 0
  private smokeDue = 0

  constructor() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', this.positions)
    geometry.setAttribute('tint', this.colors)
    geometry.setAttribute('state', this.states)
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 tint;
        attribute vec4 state;
        uniform float scale;
        uniform float size[2];
        varying vec3 color;
        varying float level;
        varying float isLeaf;
        void main() {
          vec4 seen = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * seen;
          float isThere = step(state.x, 0.999);
          isLeaf = state.z;
          float across = mix(mix(size[0], size[1], sqrt(state.x)) * state.w, ${leafSettings.size.toFixed(3)} * (0.6 + 0.4 * sin(60.0 * state.x + position.x)), isLeaf);
          gl_PointSize = isThere * scale * across / max(0.1, -seen.z);
          // A puff is flat: brought forward, or the road would cut its lower half in a straight line.
          vec4 front = projectionMatrix * vec4(seen.xy, min(seen.z + 2.0 * across, -0.5), 1.0);
          gl_Position.z = front.z / front.w * gl_Position.w;
          color = tint;
          level = isThere * state.y * mix(1.0 - state.x, 1.0 - smoothstep(0.8, 1.0, state.x), isLeaf) * smoothstep(${NEAR[0]!.toFixed(1)}, ${NEAR[1]!.toFixed(1)}, -seen.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform float light;
        uniform float opacity;
        varying vec3 color;
        varying float level;
        varying float isLeaf;
        void main() {
          float far = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(color * light, level * mix(opacity * (1.0 - smoothstep(0.1, 1.0, far)), 1.0 - smoothstep(0.7, 1.0, far), isLeaf));
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    })
    this.points = new Points(geometry, material)
    this.points.frustumCulled = false // it follows the car
    this.points.visible = false
  }

  setNight(level: number): void {
    this.uniforms.light.value = 1 + (dustSettings.night - 1) * level
  }

  /** `wet` and `cover`: of the road, 0 to 1. `scale`: pixels that a metre takes at one metre from the camera. */
  update(car: Pick<Car, 'position' | 'rotation' | 'velocity' | 'speed' | 'road' | 'wheels' | 'isStanding' | 'puddle' | 'ice' | 'leaves' | 'dirt' | 'spec' | 'readTyres'>, { wet, cover }: Pick<Weather, 'wet' | 'cover'>, scale: number, delta: number): void {
    const { rise } = dustSettings
    const { slide } = car.readTyres()
    this.uniforms.scale.value = scale
    let isSeen = false
    for (let i = 0; i < COUNT; i++) {
      const spent = this.states.getX(i)
      if (spent >= 1) continue
      isSeen = true
      this.states.setX(i, Math.min(1, spent + delta / this.lives[i]!))
      const move = this.speeds[i]!
      this.positions.setXYZ(i, this.positions.getX(i) + move.x * delta, this.positions.getY(i) + move.y * delta, this.positions.getZ(i) + move.z * delta)
      move.multiplyScalar(Math.exp(-1.5 * delta))
      if (this.states.getZ(i)) move.y -= leafSettings.fall * delta
    }

    const soil = SOILS[car.road.onGrass ? car.road.soil : 'gravel'].dust
    const { onGrass, track, index } = car.road
    const [water, snow] = track.isInTunnel(index) ? [0, 0] : [wet ** 2, cover ** 2] // a damp road gives nearly nothing
    const { color, amount, rate, speed: [from, full], follow, opacity } = snow > 0.25
      ? { ...powderSettings, amount: snow }
      : onGrass || (car.dirt > 0.25 && water < 0.3)
      ? { ...dustSettings, ...soil, amount: soil.amount * (1 - water) * (onGrass ? 1 : car.dirt), opacity: 1 } // wet soil makes no dust
      : { ...spraySettings, amount: water * (1 + 0.6 * car.puddle + SLIDE_SPRAY * slide), opacity: spraySettings.opacity * (1 + 0.6 * car.puddle) }
    const strengthAt = ([from, full]: number[]) => (car.isStanding ? Math.min(1, Math.max(0, (car.speed - from!) / (full! - from!))) : 0)
    const strength = strengthAt([from!, full!])
    if (amount > 0.05 && strength > 0) {
      this.due += rate * amount * (0.3 + 0.7 * strength) * delta
      for (; this.due >= 1; this.due--) {
        for (const wheel of REAR) this.throwUp(car, wheel, { color: tint.set(color).multiplyScalar(0.85 + 0.3 * Math.random()), thickness: (0.4 + 0.6 * strength) * opacity, follow, rise }, delta)
        isSeen = true
      }
    } else this.due = 0

    // Rubber smokes on dry asphalt only.
    const smoke = onGrass || !car.isStanding ? 0 : slide * (1 - Math.max(track.isInTunnel(index) ? 0 : Math.max(wet, cover), car.dirt, car.ice))
    if (smoke > 0.05) {
      this.smokeDue += smokeSettings.rate * (0.4 + 0.6 * smoke) * delta
      for (; this.smokeDue >= 1; this.smokeDue--) {
        for (const wheel of REAR) this.throwUp(car, wheel, { ...smokeSettings, color: tint.set(smokeSettings.color).multiplyScalar(0.9 + 0.15 * Math.random()), thickness: smokeSettings.opacity * (0.3 + 0.7 * smoke) }, delta)
        isSeen = true
      }
    } else this.smokeDue = 0

    // The air behind the car takes the leaves from the whole width of the road, but not once they stick to a wet one.
    const leaves = Math.min(1, 3 * car.leaves) * (1 - 0.75 * wet) * strengthAt(leafSettings.speed)
    if (leaves > 0.03) {
      this.leavesDue += leafSettings.rate * leaves * delta
      for (; this.leavesDue >= 1; this.leavesDue--) {
        for (const wheel of REAR) this.throwUp(car, wheel, { color: tint.copy(groundWeather.litterTint.value).multiplyScalar(0.8 + 0.9 * Math.random()), thickness: leafSettings.opacity, follow: leafSettings.follow, rise: 2 * rise, isLeaf: true }, delta)
        isSeen = true
      }
    } else this.leavesDue = 0

    this.points.visible = isSeen
    if (isSeen) this.positions.needsUpdate = this.colors.needsUpdate = this.states.needsUpdate = true
  }

  private throwUp(car: Pick<Car, 'position' | 'rotation' | 'velocity' | 'wheels' | 'spec'>, wheel: number, { color, thickness, follow, rise, life = dustSettings.life, size = 1, isLeaf = false }: Puff, delta: number): void {
    const i = this.next
    this.next = (i + 1) % COUNT
    const spot = car.wheels[wheel]!.position.clone()
    spot.y -= car.spec.dimensions.wheelRadius * 0.8
    if (isLeaf) spot.x *= 2 * Math.random() - 1 // from under the whole car
    spot.applyQuaternion(car.rotation).add(car.position)
    spot.addScaledVector(car.velocity, -delta * Math.random()) // left at any moment since the last picture
    this.positions.setXYZ(i, spot.x, spot.y, spot.z)
    this.colors.setXYZ(i, color.r, color.g, color.b)
    this.states.setXYZW(i, 0, thickness, isLeaf ? 1 : 0, size)
    this.lives[i] = life
    this.speeds[i]!.copy(car.velocity).multiplyScalar(follow).add(scatter.randomDirection().multiplyScalar(isLeaf ? 1.4 : 0.8)).setY(rise * (0.5 + Math.random()))
  }
}

const tint = new Color()
const scatter = new Vector3()
