import type { WebGLRenderer } from 'three'

const WINDOW = 0.5 // seconds averaged

/** What a frame costs. Times in milliseconds. */
export interface MeterReading {
  framesPerSecond: number
  physics: number
  /** Everything else the game computes: car, rails, camera, sound, what to load. */
  scene: number
  /** Orders sent to the graphics card. */
  drawing: number
  /** Work of the graphics card. Null when the browser does not tell. */
  graphics: number | null
  /** Orders and triangles of the last picture. */
  calls: number
  triangles: number
}

type Part = 'physics' | 'scene' | 'drawing'

interface TimerQuery {
  TIME_ELAPSED_EXT: number
  GPU_DISJOINT_EXT: number
}

/** Measures the game while it is switched on. The graphics card is always timed: the resolution follows it. */
export class Meter {
  isOn = false
  reading: MeterReading | null = null
  private readonly gl: WebGL2RenderingContext
  private readonly timer: TimerQuery | null
  private query: WebGLQuery | null = null
  /** Milliseconds of work of the graphics card for a picture. Null when the browser does not tell. */
  graphics: number | null = null
  private frames = 0
  private time = 0
  private last = 0
  private spent: Record<Part, number> = { physics: 0, scene: 0, drawing: 0 }

  constructor(private readonly renderer: WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQuery | null
  }

  toggle(): void {
    this.isOn = !this.isOn
    this.reading = null
    this.reset()
  }

  /** `delta`: seconds since the last frame. */
  begin(delta: number): void {
    if (!this.isOn) return
    this.time += delta
    if (this.time >= WINDOW && this.frames) {
      const { frames, time, spent, graphics } = this
      const { calls, triangles } = this.reading ?? { calls: 0, triangles: 0 }
      this.reading = {
        framesPerSecond: frames / time,
        physics: spent.physics / frames,
        scene: spent.scene / frames,
        drawing: spent.drawing / frames,
        graphics,
        calls,
        triangles,
      }
      this.reset()
    }
    this.frames++
    this.last = performance.now()
  }

  /** Counts the time since the last mark as spent on `part`. */
  mark(part: Part): void {
    if (!this.isOn) return
    const now = performance.now()
    this.spent[part] += now - this.last
    this.last = now
  }

  /** Around everything that draws. One answer at a time: it comes a few frames later. */
  time3D(draw: () => void): void {
    const { gl, timer } = this
    if (!timer) return draw()
    if (this.query && gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) this.graphics = (gl.getQueryParameter(this.query, gl.QUERY_RESULT) as number) / 1e6
      gl.deleteQuery(this.query)
      this.query = null
    }
    const isTiming = !this.query
    if (isTiming) {
      this.query = gl.createQuery()
      gl.beginQuery(timer.TIME_ELAPSED_EXT, this.query!)
    }
    draw()
    if (isTiming) gl.endQuery(timer.TIME_ELAPSED_EXT)
  }

  /** Right after the scene: the next effect starts the count again. */
  count(): void {
    if (this.reading) ({ calls: this.reading.calls, triangles: this.reading.triangles } = this.renderer.info.render)
  }

  private reset(): void {
    this.frames = this.time = 0
    this.spent = { physics: 0, scene: 0, drawing: 0 }
  }
}
