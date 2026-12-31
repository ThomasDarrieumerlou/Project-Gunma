import { BufferGeometry, DoubleSide, Float32BufferAttribute, MathUtils, Mesh, MeshBasicMaterial, Vector3, type PerspectiveCamera } from 'three'
import type { Strike, Weather } from '../weather/Weather'

/** Metres, seen from 1000 m: it is always drawn within sight, smaller when it is far. */
const SHAPE = { height: 420, buried: 80, steps: 16, sway: 26, width: 3.2, branches: 3 }
const SPREAD = 1.1 // radians from the middle of the view

/** The lightning itself, in the sky. */
export class Bolt {
  readonly mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: 0xe8eeff, fog: false, side: DoubleSide, transparent: true, forceSinglePass: true }))
  private drawn: Strike | null = null

  constructor(private readonly sight: number) {
    this.mesh.visible = false
  }

  update({ strike, flash }: Pick<Weather, 'strike' | 'flash'>, camera: PerspectiveCamera): void {
    this.mesh.visible = flash > 0.05
    this.mesh.material.opacity = Math.min(1, 1.5 * flash)
    if (strike === this.drawn || !strike) return
    this.drawn = strike
    this.mesh.geometry.dispose()
    this.mesh.geometry = createBolt()
    const away = Math.min(0.8 * this.sight, strike.distance)
    const ahead = camera.getWorldDirection(new Vector3())
    const angle = Math.atan2(ahead.x, ahead.z) - strike.side * SPREAD
    this.mesh.position.set(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(away).add(camera.position)
    this.mesh.rotation.y = angle
    this.mesh.scale.setScalar(MathUtils.clamp(away / strike.distance, 0.3, 1) * (away / 1000) + 0.15)
  }
}

/** A broken line that goes down, with a few thinner ones that leave it. */
function createBolt(): BufferGeometry {
  const { height, buried, steps, sway, width, branches } = SHAPE
  const positions: number[] = []
  const draw = (x: number, from: number, count: number, thick: number, drift: number): [x: number, y: number][] => {
    const step = (height + buried) / steps
    const line: [number, number][] = [[x, from]]
    for (let k = 1; k <= count; k++) line.push([line[k - 1]![0] + drift + MathUtils.randFloatSpread(2 * sway), from - k * step])
    for (let k = 0; k < count; k++) {
      const [[ax, ay], [bx, by]] = [line[k]!, line[k + 1]!]
      const [a, b] = [k, k + 1].map((at) => (thick / 2) * (1 - (0.7 * at) / count)) as [number, number]
      positions.push(ax - a, ay, 0, bx - b, by, 0, ax + a, ay, 0, ax + a, ay, 0, bx - b, by, 0, bx + b, by, 0)
    }
    return line
  }
  const trunk = draw(0, height, steps, width, 0)
  for (let k = 0; k < branches; k++) {
    const [x, y] = trunk[MathUtils.randInt(3, steps - 6)]!
    draw(x, y, MathUtils.randInt(3, 5), width / 2, Math.random() < 0.5 ? -sway : sway)
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
}
