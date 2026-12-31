import { AdditiveBlending, Color, DoubleSide, Group, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import type { Car } from '../car'
import type { NightLight } from '../lighting/Lighting'
import type { Lamp } from '../scenery/carModel'
import { cameraSettings } from './cameraSettings'

const { damp, lerp } = MathUtils
const EASE = 8 // per second: the trail follows the pedal without a jump

const vertexShader = /* glsl */ `
  uniform float width;
  uniform vec3 start; // where the trail leaves the lamp, in metres
  uniform vec3 end; // and where it ends: elsewhere while the car turns, so it bends
  varying vec2 at; // -1 to 1 across, 0 to 1 along

  void main() {
    at = vec2(position.x * 2.0, position.z);
    vec3 middle = mix(start, end, at.y) * at.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(middle + vec3(position.x * width, 0.0, 0.0), 1.0);
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 color;
  uniform float level;
  uniform float flow;
  uniform float life;
  varying vec2 at;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    // Threads of light, long and thin, that run backwards. Each has its own length.
    float threads = noise(vec2(at.x * 4.0 + 8.0, at.y * 2.0 - flow));
    float reach = 1.0 - life * 0.6 * noise(vec2(at.x * 3.0 + 40.0, flow * 0.5));
    float fade = pow(max(0.0, 1.0 - at.y / reach), 1.6) * (1.0 - at.x * at.x);
    gl_FragColor = vec4(color, level * fade * mix(1.0, 0.3 + 1.4 * threads, life));
    #include <colorspace_fragment>
  }
`

/** What the rear lights leave behind them at speed. Goes on the model of the car. */
export class LightTrails implements NightLight {
  readonly root = new Group()
  private readonly trails: { lamp: Lamp; mesh: Mesh }[]
  private readonly uniforms = {
    color: { value: new Color() },
    width: { value: 0 },
    start: { value: new Vector3() },
    end: { value: new Vector3() },
    level: { value: 0 },
    /** How far the threads of light have run. */
    flow: { value: 0 },
    life: { value: cameraSettings.trail.life },
  }
  private night = 0
  private strength = 0
  /** Where the end of the trail points, in the world. It comes after the car. */
  private readonly late = new Vector3()

  constructor(lamps: readonly Lamp[]) {
    const { uniforms } = this
    const ribbon = new PlaneGeometry(1, 1, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.5)
    const material = new ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })
    this.trails = lamps
      .filter(({ isFront }) => !isFront)
      .map((lamp) => {
        const mesh = new Mesh(ribbon, material)
        lamp.mesh.geometry.computeBoundingBox()
        const box = lamp.mesh.geometry.boundingBox!
        box.getCenter(mesh.position).setZ(box.max.z)
        mesh.frustumCulled = false // its shape is only known to the graphics card
        uniforms.color.value.set(lamp.glow)
        uniforms.width.value = box.max.x - box.min.x
        this.root.add(mesh)
        return { lamp, mesh }
      })
  }

  /** The rear lights are on: 0 by day, 1 at night. */
  setNight(level: number): void {
    this.night = level
  }

  /** `rush` is how much the speed is felt, 0 to 1. */
  update({ velocity, rotation }: Pick<Car, 'velocity' | 'rotation'>, isBraking: boolean, rush: number, delta: number): void {
    const { length, braking, driving, lag } = cameraSettings.trail
    const { start, end, level, flow } = this.uniforms
    this.strength = damp(this.strength, isBraking ? braking : driving * this.night, EASE, delta)
    level.value = this.strength * rush
    flow.value = (flow.value + delta * lerp(3, 9, rush)) % 1000

    const toCar = rotation.clone().invert()
    const back = start.value.copy(velocity).negate().normalize()
    if (rush === 0) this.late.copy(back) // nothing to see: ready for the next time
    else this.late.lerp(back, 1 - Math.exp(-delta / lag))
    end.value.copy(this.late).applyQuaternion(toCar).multiplyScalar(length * rush)
    back.applyQuaternion(toCar).multiplyScalar(length * rush)
    for (const { lamp, mesh } of this.trails) mesh.visible = !lamp.isBroken && level.value > 0.005
  }
}
