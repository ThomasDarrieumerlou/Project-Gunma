import { Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, type PerspectiveCamera } from 'three'
import type { Weather } from '../weather/Weather'

export interface FallSettings {
  box: number[]
  ahead: number
  fall: number
  trace: number
  longest: number
  width: number
  opacity: number
  sky: number
  lamps: number
  /** 1 is a round flake, 0 a streak with a bright head. */
  isSoft: number
  /** Metres it swings sideways while it falls. */
  sway: number
}

export const rainSettings: FallSettings = {
  /** Metres around the camera where drops are drawn: width, height, depth. The same drops come back, further on. */
  box: [32, 18, 32],
  /** Share of the depth of the box that lies ahead of the camera rather than around it. */
  ahead: 0.35,
  /** m/s. */
  fall: 9,
  /** Seconds a drop leaves its trace on the picture, and longest trace in metres. */
  trace: 0.028,
  longest: 1.1,
  /** Metres. */
  width: 0.009,
  opacity: 0.6,
  /** Brightness by the light of the sky, and by lamps and headlights. */
  sky: 0.6,
  lamps: 0.03,
  isSoft: 0,
  sway: 0,
}

/** At speed, flakes stretch and run at the car. */
export const snowfallSettings: FallSettings = {
  ...rainSettings,
  box: [26, 14, 26],
  fall: 1.3,
  trace: 0.009,
  longest: 0.28,
  width: 0.024,
  opacity: 0.85,
  sky: 0.95,
  lamps: 0.05,
  isSoft: 1,
  sway: 0.35,
}

/** Dead leaves that come down from the trees. Their colour is the one of the season. */
export const leafFallSettings: FallSettings = {
  ...rainSettings,
  box: [36, 13, 36],
  fall: 0.85,
  trace: 0.012,
  longest: 0.12,
  width: 0.06,
  opacity: 0.95,
  sky: 1.5,
  lamps: 0.05,
  isSoft: 1,
  sway: 0.9,
}

const vertexShader = /* glsl */ `
  #include <common>
  // Three.js writes this part for pixels: it holds a function, unused here, that needs what a vertex does not have.
  #define dFdx(x) (x)
  #define dFdy(x) (x)
  #include <lights_pars_begin>
  attribute vec3 seed;
  uniform vec3 box, fallen, middle, trace;
  uniform vec2 clear;
  uniform float width, pixel, sky, lamps, sway, isSoft;
  varying vec3 vColor;
  varying vec2 vAt; // -1 to 1 across, 0 to 1 along
  varying float vLevel;

  void main() {
    vec3 swing = sway * sin(6.2832 * (seed + fallen.y / box.y * vec3(2.0, 0.0, 3.0))) * vec3(1.0, 0.0, 1.0); // whole turns: fallen comes back to 0
    vec3 around = mod(seed * box + fallen + swing - middle, box) - 0.5 * box;
    vec3 head = (viewMatrix * vec4(middle + around, 1.0)).xyz;
    vec3 tail = head - (viewMatrix * vec4(trace, 0.0)).xyz;
    vec3 spot = mix(head, tail, position.y + 0.5);
    // Never thinner than a pixel, which would flicker: paler instead.
    float drawn = max(width, -pixel * spot.z);
    vec3 side = normalize(cross(tail - head, spot) + vec3(1e-5, 0.0, 0.0));
    gl_Position = projectionMatrix * vec4(spot + side * position.x * drawn, 1.0);

    vec3 edge = smoothstep(vec3(0.5), vec3(0.35), abs(around / box));
    vLevel = width / drawn * edge.x * edge.y * edge.z * smoothstep(clear.x, clear.y, length(head));
    vAt = vec2(position.x * 2.0, position.y + 0.5);

    vec3 light = vec3(0.0);
    IncidentLight lamp;
    #if NUM_POINT_LIGHTS > 0
      for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
        getPointLightInfo(pointLights[i], head, lamp);
        light += lamp.color;
      }
    #endif
    #if NUM_SPOT_LIGHTS > 0
      for (int i = 0; i < NUM_SPOT_LIGHTS; i++) {
        getSpotLightInfo(spotLights[i], head, lamp);
        light += lamp.color;
      }
    #endif
    vColor = min(vec3(0.9), light * lamps);
    #if NUM_HEMI_LIGHTS > 0
      vec3 above = hemisphereLights[0].skyColor;
      vColor += mix(above, vec3(dot(above, vec3(0.3, 0.4, 0.3))) * 1.15, isSoft) * sky; // a flake is white, a drop has the colour of the sky
    #endif
  }
`

const fragmentShader = /* glsl */ `
  uniform float opacity, isSoft;
  uniform vec3 tint;
  varying vec3 vColor;
  varying vec2 vAt;
  varying float vLevel;
  void main() {
    gl_FragColor = vec4(vColor * tint, opacity * vLevel * (1.0 - vAt.x * vAt.x) * mix(1.0 - 0.7 * vAt.y, 4.0 * vAt.y * (1.0 - vAt.y), isSoft));
    #include <colorspace_fragment>
  }
`

/** Rain or snow around the camera. The graphics card moves every drop: the processor only gives the wind and the speed. */
export class Rain {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private readonly fallen = new Vector3()
  private readonly middle = new Vector3()
  private readonly trace = new Vector3()
  private readonly last = new Vector3(NaN)

  /** Metres around the camera without any, then with all of them. */
  setClear([from, to]: readonly number[]): void {
    this.mesh.material.uniforms.clear!.value.set(from, to)
  }

  /** `drops`: under the heaviest fall. `tint` may change afterwards. */
  constructor(private readonly drops: number, private readonly settings = rainSettings, tint = new Color(1, 1, 1)) {
    const { box, width, opacity, sky, lamps, isSoft, sway } = settings
    const geometry = new InstancedBufferGeometry()
    const sheet = new PlaneGeometry(1, 1)
    geometry.setIndex(sheet.index)
    geometry.setAttribute('position', sheet.getAttribute('position'))
    geometry.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: drops * 3 }, Math.random), 3))
    const material = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.lights, { width: { value: width }, pixel: { value: 0 }, opacity: { value: opacity }, sky: { value: sky }, lamps: { value: lamps }, isSoft: { value: isSoft }, sway: { value: sway } }]),
      vertexShader,
      fragmentShader,
      lights: true,
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
    })
    // Not copied by the merge: they move.
    Object.assign(material.uniforms, { clear: { value: new Vector2(0.6, 2) }, tint: { value: tint }, box: { value: box }, fallen: { value: this.fallen }, middle: { value: this.middle }, trace: { value: this.trace } })
    this.mesh = new Mesh(geometry, material)
    this.mesh.frustumCulled = false // it follows the camera
    this.mesh.renderOrder = 3 // over the sky
  }

  /** `amount`: 0 to 1. `scale`: pixels that a metre takes at one metre from the camera. */
  update(amount: number, { wind, gale, windWay }: Pick<Weather, 'wind' | 'gale' | 'windWay'>, camera: PerspectiveCamera, scale: number, delta: number): void {
    const { box, ahead, fall, trace, longest, width, isSoft } = this.settings
    const count = Math.round(this.drops * amount)
    this.mesh.visible = count > 0
    this.mesh.geometry.instanceCount = count
    const { position } = camera
    const moved = this.trace.copy(position).sub(this.last)
    // After a jump, or on the first picture, the speed of the camera means nothing.
    if (delta <= 0 || !(moved.length() < 120 * delta)) moved.set(0, 0, 0)
    this.last.copy(position)
    if (!count) return
    const drop = velocity.copy(windWay).multiplyScalar(wind * (1 + 0.6 * gale)).setY(-fall)
    this.fallen.addScaledVector(drop, delta)
    this.fallen.set(this.fallen.x % box[0]!, this.fallen.y % box[1]!, this.fallen.z % box[2]!) // numbers stay small, thus exact
    this.trace.copy(drop).addScaledVector(moved, delta > 0 ? -1 / delta : 0).multiplyScalar(trace).clampLength(isSoft * width, longest)
    this.middle.copy(position).add(camera.getWorldDirection(forward).setY(0).multiplyScalar(ahead * box[2]!))
    this.mesh.material.uniforms.pixel!.value = 1 / scale
  }
}

const velocity = new Vector3()
const forward = new Vector3()
