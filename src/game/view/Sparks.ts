import { AdditiveBlending, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Float32BufferAttribute, Mesh, ShaderMaterial, Vector3 } from 'three'
import type { Car, Contact } from '../car'

export const sparkSettings = {
  /** Per second, along a rail at `speed[1]` m/s. None under `speed[0]`. */
  rate: 420,
  speed: [5, 25],
  /** At once, in a hit of `hit[1]` m/s against steel. None under `hit[0]`. */
  burst: 80,
  hit: [3, 15],
  /** Seconds one lasts, at least and at most. */
  life: [0.2, 0.65],
  /** Share of the speed of the car that one keeps, then m/s in any direction. */
  follow: 0.65,
  spread: 3.2,
  /** Metres across, and seconds of its way that it draws. */
  width: 0.022,
  trail: 0.035,
}

const COUNT = 320
const GRAVITY = 9.81

/** Hot steel torn off by a rail or a wall. */
export class Sparks {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private readonly spots = new InstancedBufferAttribute(new Float32Array(COUNT * 3), 3)
  private readonly moves = new InstancedBufferAttribute(new Float32Array(COUNT * 3), 3)
  /** Share of its life each one has spent, 1 when it is out. */
  private readonly spent = new InstancedBufferAttribute(new Float32Array(COUNT).fill(1), 1)
  private readonly lives = new Float32Array(COUNT).fill(1)
  private next = 0
  private due = 0

  constructor() {
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)) // across, then back along its way
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    geometry.setAttribute('spot', this.spots)
    geometry.setAttribute('move', this.moves)
    geometry.setAttribute('spent', this.spent)
    geometry.instanceCount = COUNT
    const material = new ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 spot;
        attribute vec3 move;
        attribute float spent;
        varying float left;
        varying float along;
        void main() {
          vec4 head = modelViewMatrix * vec4(spot, 1.0);
          vec4 tail = modelViewMatrix * vec4(spot - move * ${sparkSettings.trail.toFixed(3)}, 1.0);
          vec2 way = tail.xy - head.xy;
          vec2 side = length(way) > 0.0001 ? normalize(vec2(-way.y, way.x)) : vec2(1.0, 0.0);
          vec4 seen = mix(head, tail, position.y);
          // Far away, never thinner than about a dot.
          seen.xy += side * position.x * max(${sparkSettings.width.toFixed(3)}, -seen.z * 0.0026);
          left = 1.0 - spent;
          along = position.y;
          gl_Position = spent < 1.0 ? projectionMatrix * seen : vec4(0.0, 0.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float left;
        varying float along;
        void main() {
          // White when it leaves the steel, then yellow, then red.
          vec3 color = vec3(1.0, 0.25 + 0.7 * left, 0.05 + 0.75 * left * left * left);
          gl_FragColor = vec4(color, min(1.0, 3.0 * left) * (1.0 - along));
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide, // each one turns its face either way
    })
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false // they follow the car
    this.mesh.visible = false
  }

  update({ position, velocity }: Pick<Car, 'position' | 'velocity'>, { at, scrape, impact }: Contact, delta: number): void {
    const { rate, speed, burst, hit } = sparkSettings
    let isSeen = false
    for (let i = 0; i < COUNT; i++) {
      if (this.spent.getX(i) >= 1) continue
      isSeen = true
      this.spent.setX(i, Math.min(1, this.spent.getX(i) + delta / this.lives[i]!))
      const fall = this.moves.getY(i) - GRAVITY * delta
      const y = this.spots.getY(i) + fall * delta
      const isDown = y < position.y && fall < 0 // the road is about as high as the wheels
      this.moves.setY(i, isDown ? -0.35 * fall : fall)
      this.spots.setXYZ(i, this.spots.getX(i) + this.moves.getX(i) * delta, Math.max(y, isDown ? position.y : y), this.spots.getZ(i) + this.moves.getZ(i) * delta)
    }
    if (at) {
      const share = (value: number, [from, full]: number[]) => Math.min(1, Math.max(0, (value - from!) / (full! - from!)))
      this.due += rate * share(scrape, speed) * delta + burst * share(impact, hit)
      for (; this.due >= 1; this.due--) {
        this.light(at, velocity, delta)
        isSeen = true
      }
    }
    this.mesh.visible = isSeen
    if (isSeen) this.spots.needsUpdate = this.moves.needsUpdate = this.spent.needsUpdate = true
  }

  private light(at: Vector3, velocity: Vector3, delta: number): void {
    const { life, follow, spread } = sparkSettings
    const i = this.next
    this.next = (i + 1) % COUNT
    move.copy(velocity).multiplyScalar(follow * (0.6 + 0.6 * Math.random())).add(way.randomDirection().multiplyScalar(spread * Math.random()))
    move.y = 0.5 + Math.abs(move.y)
    const late = delta * Math.random() // torn off at any moment since the last picture
    this.spots.setXYZ(i, at.x - velocity.x * late, at.y, at.z - velocity.z * late)
    this.moves.setXYZ(i, move.x, move.y, move.z)
    this.spent.setX(i, 0)
    this.lives[i] = life[0]! + (life[1]! - life[0]!) * Math.random()
  }
}

const move = new Vector3()
const way = new Vector3()
