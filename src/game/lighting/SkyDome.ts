import {
  BackSide,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  Points,
  PointsMaterial,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three'

const RADIUS = 800
const STARS = 1200

const vertexShader = `
  varying vec3 direction;
  void main() {
    direction = position;
    gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; // behind everything
  }`

const fragmentShader = `
  uniform vec3 zenith, horizon, sunColor, sun;
  uniform float moonlight;
  varying vec3 direction;
  void main() {
    vec3 look = normalize(direction);
    vec3 color = mix(horizon, zenith, pow(clamp(look.y, 0.0, 1.0), 0.5));
    float near = dot(look, sun);
    color += sunColor * (0.35 * pow(max(near, 0.0), 24.0) * smoothstep(-0.2, 0.05, sun.y) + 2.0 * smoothstep(0.9994, 0.9997, near));
    color += vec3(0.75, 0.8, 0.9) * moonlight * (smoothstep(0.99985, 0.9999, -near) + 0.06 * pow(max(-near, 0.0), 300.0));
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }`

/** The sky around the camera: its colours, the sun, the moon facing it, and the stars. */
export class SkyDome {
  readonly root = new Group()
  readonly zenith = new Color()
  readonly horizon = new Color()
  readonly sunColor = new Color()
  /** Unit vector towards the sun. */
  readonly sun = new Vector3()
  private readonly material: ShaderMaterial
  private readonly stars = createStars()

  constructor() {
    const { zenith, horizon, sunColor, sun } = this
    const uniforms = { zenith: { value: zenith }, horizon: { value: horizon }, sunColor: { value: sunColor }, sun: { value: sun }, moonlight: { value: 0 } }
    this.material = new ShaderMaterial({ uniforms, vertexShader, fragmentShader, side: BackSide, depthWrite: false })
    const dome = new Mesh(new SphereGeometry(RADIUS, 32, 24), this.material)
    dome.renderOrder = 2 // last: only the pixels that nothing covers
    dome.frustumCulled = false
    this.root.add(dome, this.stars)
  }

  /** Metres that the camera sees: the stars must be closer. */
  setDistance(distance: number): void {
    this.root.scale.setScalar(Math.min(1, (0.95 * distance) / RADIUS))
  }

  /** The moon and the stars: 0 by day, 1 deep in the night. */
  setStars(level: number): void {
    this.material.uniforms.moonlight!.value = level
    this.stars.material.opacity = level
    this.stars.visible = level > 0
  }
}

function createStars(): Points<BufferGeometry, PointsMaterial> {
  const positions: number[] = []
  const star = new Vector3()
  for (let i = 0; i < STARS; i++) {
    star.randomDirection().multiplyScalar(RADIUS * 0.98)
    positions.push(star.x, Math.abs(star.y), star.z)
  }
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
  const stars = new Points(geometry, new PointsMaterial({ color: 0xcfdcff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false }))
  stars.renderOrder = -1
  return stars
}
