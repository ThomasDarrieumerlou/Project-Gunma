import { CircleGeometry, Color, FramebufferTexture, LinearFilter, Matrix4, Mesh, PerspectiveCamera, ShaderMaterial, Vector2, Vector3, type Object3D, type PerspectiveCamera as Camera, type Scene, type WebGLRenderer } from 'three'
import { GLASS, mirrorSettings } from '../scenery/mirrors'

/** How the closest mirror shows what is in front of it. */
export const reflectionSettings = {
  /** Metres from which it is worth a picture. */
  reach: 55,
  /** Seconds between two pictures. */
  every: 0.15,
  /** Metres it shows: what is further would be a dot in the glass. */
  distance: 170,
  /** Degrees it shows: a convex glass sees wide. */
  field: 62,
}

/**
 * A real reflection in the closest mirror only, and a few times per second: it costs a second look at the scene.
 * The picture is drawn in a corner of the canvas before the real one, with the same shaders, then kept.
 */
export class Mirrors {
  /** The glass that shows it, over the plain one. */
  readonly glass: Mesh<CircleGeometry, ShaderMaterial>
  private readonly eye: PerspectiveCamera
  private readonly picture: FramebufferTexture
  private readonly spots: { at: Vector3; front: Vector3; place: Matrix4 }[]
  private current = -1
  private wait = 0

  /** `size`: pixels of the picture, 0 for none. `isStraight`: false once a mirror was hit. */
  constructor(
    places: Matrix4[],
    private readonly isStraight: (index: number) => boolean,
    private readonly size: number,
  ) {
    const { radius, tilt } = mirrorSettings
    this.spots = places.map((place) => ({
      at: GLASS.clone().applyMatrix4(place),
      front: new Vector3(0, -Math.sin(tilt), Math.cos(tilt)).transformDirection(place),
      place: place.clone().multiply(new Matrix4().makeRotationX(tilt).setPosition(GLASS)).multiply(new Matrix4().makeTranslation(0, 0, 0.012)),
    }))
    this.eye = new PerspectiveCamera(reflectionSettings.field, 1, 0.6, reflectionSettings.distance)
    this.picture = new FramebufferTexture(Math.max(1, size), Math.max(1, size))
    this.picture.minFilter = this.picture.magFilter = LinearFilter
    this.glass = new Mesh(
      new CircleGeometry(radius, 32),
      new ShaderMaterial({
        uniforms: { picture: { value: this.picture } },
        vertexShader: /* glsl */ `
          varying vec2 spot;
          void main() {
            spot = uv * 2.0 - 1.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        // The picture is in the colours of the screen already. Left and right are swapped, and the edges are squeezed.
        fragmentShader: /* glsl */ `
          uniform sampler2D picture;
          varying vec2 spot;
          void main() {
            float far = dot(spot, spot);
            vec2 at = spot * (0.78 + 0.2 * far) * vec2(-0.5, 0.5) + 0.5;
            gl_FragColor = vec4(texture2D(picture, at).rgb * (0.92 - 0.3 * far * far), 1.0);
          }`,
      }),
    )
    this.glass.matrixAutoUpdate = false
    this.glass.visible = false
  }

  /** `hidden`: what must not be seen in it, as the rain, that only falls around the player. */
  update(renderer: WebGLRenderer, scene: Scene, camera: Camera, hidden: Object3D[], delta: number): void {
    if (!this.size) return
    const next = this.findClosest(camera)
    this.wait -= delta
    if (next !== this.current) this.wait = 0
    this.current = next
    this.glass.visible = next >= 0
    if (next < 0 || this.wait > 0) return
    this.wait = reflectionSettings.every
    const { at, front, place } = this.spots[next]!
    this.glass.matrix.copy(place)
    this.glass.matrixWorldNeedsUpdate = true
    const { eye, size } = this
    eye.position.copy(at)
    eye.lookAt(at.clone().sub(camera.position).normalize().reflect(front).add(at))

    const shown = [...hidden, this.glass].filter(({ visible }) => visible)
    for (const object of shown) object.visible = false
    const ratio = renderer.getPixelRatio()
    const { width, height } = renderer.getSize(new Vector2())
    const side = size / ratio
    renderer.setViewport(0, 0, side, side)
    renderer.setScissor(0, 0, side, side)
    renderer.setScissorTest(true)
    const clear = renderer.getClearColor(new Color())
    renderer.setClearColor(scene.fog?.color ?? clear) // the sky is too far to be drawn: the colour of the horizon is enough
    renderer.render(scene, eye)
    renderer.setClearColor(clear)
    renderer.copyFramebufferToTexture(this.picture)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, width, height)
    for (const object of shown) object.visible = true
  }

  dispose(): void {
    this.picture.dispose()
  }

  /** The closest one that is in front of the player and turned to them, or -1. */
  private findClosest(camera: Camera): number {
    const ahead = camera.getWorldDirection(new Vector3())
    const way = new Vector3()
    let [best, least] = [-1, reflectionSettings.reach]
    this.spots.forEach(({ at, front }, i) => {
      way.subVectors(at, camera.position)
      const distance = way.length()
      if (distance >= least || way.dot(ahead) < 0.6 * distance || way.dot(front) > -0.15 * distance || !this.isStraight(i)) return
      ;[best, least] = [i, distance]
    })
    return best
  }
}
