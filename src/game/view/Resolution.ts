import type { ViewSettings } from './settings'

const WINDOW = 0.5 // seconds measured before a decision
const STALL = 0.1 // seconds: a longer frame is a pause, not a slow picture
const PAUSES = 3 // that many in a row are no pauses any more: the picture is very slow
const PATIENCE = 4 // seconds at full speed before trying a sharper picture
const MAX_PATIENCE = 120
const FULL = 0.85 // of the time of a frame: what the graphics card may take after a change
const FIXED = 0.4 // share of its work that does not depend on the resolution, as measured: triangles, orders
const IDLE = 0.6 // below this share of the time of a frame, the graphics card is not what is late

/** Picks the resolution that keeps the game smooth. */
export class Resolution {
  private level = 0
  private time = 0
  private frames = 0
  private smooth = 0
  private patience = PATIENCE
  private stalls = 0

  constructor(private readonly settings: ViewSettings['resolution']) {}

  /** Share of the full resolution. */
  get share(): number {
    return this.settings.levels[this.level]!
  }

  /**
   * `delta`: seconds since the last frame. `graphics`: milliseconds of work of the graphics card for one, when the browser tells.
   * Tells whether the share changed.
   */
  update(delta: number, graphics: number | null = null): boolean {
    this.stalls = delta >= STALL ? this.stalls + 1 : 0
    if (this.stalls && this.stalls < PAUSES) {
      this.time = this.frames = 0
      return false
    }
    this.time += delta
    this.frames++
    if (this.time < WINDOW) return false
    const { levels, target } = this.settings
    const rate = this.frames / this.time
    const isLate = rate < target
    this.smooth = isLate ? 0 : this.smooth + this.time
    this.time = this.frames = 0
    /** Part of the time of a frame that the graphics card would take at another level. */
    const loadAt = (level: number) => (graphics! * target * (FIXED + (1 - FIXED) * (levels[level]! / this.share) ** 2)) / 1000

    if (isLate && this.level < levels.length - 1) {
      if (graphics !== null && loadAt(this.level) < IDLE) return false // a blurred picture would not help
      // Straight to the level that should do, rather than through all the others.
      const fits = levels.findIndex((share, level) => level > this.level && (graphics === null ? share <= this.share * Math.sqrt(rate / target) : loadAt(level) < FULL))
      this.level = fits < 0 ? levels.length - 1 : fits
      // It was too much: longer before the next try, or the picture would keep changing.
      this.patience = Math.min(MAX_PATIENCE, this.patience * 2)
      return true
    }
    // Not even tried when it is known to be too much: each try would be felt.
    if (this.smooth >= (graphics === null ? this.patience : PATIENCE) && this.level > 0 && (graphics === null || loadAt(this.level - 1) < FULL)) {
      this.level--
      this.smooth = 0
      return true
    }
    return false
  }
}
