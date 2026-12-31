import {
  AddEquation, Camera, CustomBlending, DynamicDrawUsage, HalfFloatType, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, LinearFilter, Mesh, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, RedFormat, ShaderMaterial, SrcAlphaFactor, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { Droplets, MARK, type Forces, type Pane } from './Droplets'
import { screenSettings, type ScreenWeather } from './ScreenWeather'

const WIDTH = 1280
const HEIGHT = 768
const DRIES = 0.0045 // thickness of an average drop

/** How thick the water is all over the glass. Drops write on it as they run, so their trails stay, then dry. */
export class WaterMap {
  readonly droplets = new Droplets()
  private readonly target = new WebGLRenderTarget(WIDTH, HEIGHT, { type: HalfFloatType, format: RedFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false })
  private readonly camera = new Camera()
  private readonly uniforms = {
    size: { value: new Vector3() }, blown: { value: 0 },
    keep: { value: 0 }, dries: { value: 0 }, sweep: { value: 1 }, side: { value: 1 }, swing: { value: new Vector2() }, wipers: { value: [new Vector3(), new Vector3()] },
  }

  /** Dries the whole glass a little, and clears what the wipers have just swept. */
  private readonly drying = new FullScreenQuad(new ShaderMaterial({
    uniforms: this.uniforms,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 size, wipers[2];
      uniform vec2 swing;
      uniform float keep, dries, sweep, side;
      varying vec2 at;
      void main() {
        float left = keep, lost = dries;
        if (swing.x != swing.y) {
          vec2 g = vec2(mix(-size.x, size.x, at.x) * side, mix(size.y, size.z, at.y));
          for (int i = 0; i < 2; i++) {
            vec2 rel = g - wipers[i].xy;
            float turn = atan(rel.y, rel.x) / sweep;
            if (length(rel) < wipers[i].z && turn > min(swing.x, swing.y) - 0.01 && turn < max(swing.x, swing.y) + 0.01) left = lost = 0.0;
          }
        }
        gl_FragColor = vec4(-lost, 0.0, 0.0, left); // the edge goes first: drops shrink
      }
    `,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: SrcAlphaFactor,
    depthTest: false, depthWrite: false,
  }))

  private readonly buffer = new InstancedInterleavedBuffer(this.droplets.marks, MARK)
  private readonly drops = new Mesh(new InstancedBufferGeometry(), new ShaderMaterial({
    uniforms: this.uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 way;
      attribute vec3 kind;
      uniform vec3 size;
      varying vec2 at; // across, and past the middle of the head
      varying vec4 drop; // radius, run so far, 1 when it runs, length of this step
      void main() {
        vec2 step = way.zw - way.xy;
        float far = length(step);
        vec2 along = far > 1e-6 ? step / far : vec2(0.0, -1.0);
        drop = vec4(kind, far);
        // It covers the head of the frame before as well.
        at = vec2(position.x * 2.6 * kind.x, position.y > 0.0 ? 1.3 * kind.x : -far - 2.6 * kind.x);
        vec2 g = way.zw + along * at.y + vec2(along.y, -along.x) * at.x;
        gl_Position = vec4(g.x / size.x, 2.0 * (g.y - size.y) / (size.z - size.y) - 1.0, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float blown;
      varying vec2 at;
      varying vec4 drop;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      float noise(float x) { return mix(hash(floor(x)), hash(floor(x) + 1.0), smoothstep(0.0, 1.0, fract(x))); }
      void main() {
        float radius = drop.x;
        vec2 p = at / radius;
        if (drop.z < 0.5) { // one that stays: never a perfect disc, and longer when the air stretched it
          p.y = (p.y + 0.5 * drop.w / radius) / (1.0 + 0.5 * drop.w / radius);
          float turn = atan(p.y, p.x);
          p *= 1.0 + 0.09 * sin(2.0 * turn + drop.y) + 0.07 * sin(3.0 * turn + 1.7 * drop.y);
          float dome = 1.0 - dot(p, p);
          if (dome <= 0.0) discard;
          gl_FragColor = vec4(radius * dome, 0.0, 0.0, smoothstep(0.0, 0.3, dome));
          return;
        }
        vec2 head = p.y > 0.0 ? p : vec2(p.x * (1.0 - 0.2 * p.y), p.y * 0.5); // a pear
        float dome = 1.0 - dot(head, head);
        // Behind it, a string of beads when slow, a thread of water when the air pulls it.
        float run = drop.y + at.y;
        float bead = mix(smoothstep(0.35, 0.75, noise(run * 110.0)), 0.55 + 0.45 * noise(run * 60.0), blown);
        float wide = p.x / (0.25 + 0.4 * bead);
        float trail = p.y < 0.0 ? 0.5 * bead * (1.0 - wide * wide) : 0.0;
        float covered = smoothstep(1.0, 0.75, length(vec2(p.x, max(0.0, p.y))));
        gl_FragColor = vec4(radius * max(0.0, max(dome, trail)) * covered, 0.0, 0.0, covered);
      }
    `,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    depthTest: false, depthWrite: false,
  }))

  constructor(private readonly renderer: WebGLRenderer) {
    const { geometry } = this.drops
    const { index, attributes: { position } } = new PlaneGeometry(1, 1)
    geometry.setIndex(index).setAttribute('position', position!)
    this.buffer.setUsage(DynamicDrawUsage)
    geometry.setAttribute('way', new InterleavedBufferAttribute(this.buffer, 4, 0))
    geometry.setAttribute('kind', new InterleavedBufferAttribute(this.buffer, 3, 4))
    geometry.instanceCount = 0
    this.drops.frustumCulled = false
    this.write() // built now rather than at the first drop. It also empties the map.
  }

  get texture() {
    return this.target.texture
  }

  update(weather: ScreenWeather, pane: Pane, forces: Forces, delta: number): void {
    const { droplets, uniforms } = this
    uniforms.swing.value.set(uniforms.swing.value.y, weather.swing)
    droplets.update(weather, pane, forces, delta)
    uniforms.size.value.copy(pane.size)
    uniforms.blown.value = weather.blown
    const [still, fast] = screenSettings.drops.dries
    const seconds = still + (fast - still) * weather.blown
    uniforms.keep.value = Math.exp(-delta / (2 * seconds))
    uniforms.dries.value = (DRIES * delta) / seconds
    uniforms.sweep.value = pane.sweep
    uniforms.side.value = pane.side
    uniforms.wipers.value.forEach((wiper, i) => (pane.wipers[i] ? wiper.copy(pane.wipers[i]) : wiper.set(0, 0, 0)))
    this.drops.geometry.instanceCount = droplets.count
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0, droplets.count * MARK)
    this.buffer.needsUpdate = true
    this.write()
  }

  dispose(): void {
    this.target.dispose()
    this.drops.geometry.dispose()
    this.drops.material.dispose()
    this.drying.material.dispose()
    this.drying.dispose()
  }

  private write(): void {
    const { renderer } = this
    const { autoClear } = renderer
    renderer.autoClear = false
    renderer.setRenderTarget(this.target)
    this.drying.render(renderer)
    renderer.render(this.drops, this.camera)
    renderer.setRenderTarget(null)
    renderer.autoClear = autoClear
  }
}
