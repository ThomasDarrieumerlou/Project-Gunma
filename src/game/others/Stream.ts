import { blendPoses, type Pose } from './pose'

const PERIOD = 50 // milliseconds between two poses
const MARGIN = 1.2 // of the worst delay seen lately
const MOST_BEHIND = 500
const CATCH_UP = 0.1 // share of the real time: nobody sees a car 10 % too fast for a moment
const LOST = 1500 // milliseconds: too far from the right moment to slide back to it
const BLIND = 200 // milliseconds a car goes on by itself when nothing comes
const KEPT = 60
const FORGETS = { best: 0.002, late: 0.01 } // per pose

/**
 * The poses of a car as they come: late, irregular, some lost. Read a little behind, so that there is nearly always one
 * before and one after. How far behind follows the network. The clocks of the two computers need not agree.
 */
export class Stream {
  private poses: { stamp: number; pose: Pose }[] = []
  /** Shortest way here, which also holds the difference between both clocks, and how much longer some take. */
  private best = Infinity
  private late = 0
  /** Between the clock here and the moment shown. */
  private behind: number | null = null
  private readAt = 0
  private heardAt = -Infinity

  get latest(): Pose | null {
    return this.poses.at(-1)?.pose ?? null
  }

  /** When the car was at `latest`. */
  get latestAt(): number {
    return this.poses.at(-1)?.stamp ?? -Infinity
  }

  /** `stamp`: when the car was there, on the clock of its player. `now`: on this one. Milliseconds. */
  add(stamp: number, pose: Pose, now: number): void {
    const last = this.poses.at(-1)
    if (last && stamp <= last.stamp) return // overtaken by a newer one
    const lag = now - stamp
    this.best = lag < this.best ? lag : this.best + (lag - this.best) * FORGETS.best
    this.late = Math.max(lag - this.best, this.late * (1 - FORGETS.late))
    this.heardAt = now
    this.poses.push({ stamp, pose })
    if (this.poses.length > KEPT) this.poses.shift()
  }

  /** Milliseconds without news. */
  silence(now: number): number {
    return now - this.heardAt
  }

  /** Where the car is to be shown now. False before the first pose. */
  at(now: number, out: Pose): boolean {
    const { poses } = this
    if (!poses.length) return false
    const goal = this.best + PERIOD + Math.min(MOST_BEHIND, this.late * MARGIN)
    if (this.behind === null || Math.abs(goal - this.behind) > LOST) this.behind = goal
    const most = CATCH_UP * (now - this.readAt)
    this.behind += Math.min(most, Math.max(-most, goal - this.behind))
    this.readAt = now
    const moment = now - this.behind
    const next = poses.findIndex(({ stamp }) => stamp > moment)
    if (next === 0 || poses.length === 1) {
      out.set(poses[0]!.pose)
      return true
    }
    const [a, b] = next < 0 ? [poses.at(-2)!, poses.at(-1)!] : [poses[next - 1]!, poses[next]!]
    blendPoses(a.pose, b.pose, (Math.min(moment, b.stamp + BLIND) - a.stamp) / (b.stamp - a.stamp), out)
    return true
  }
}
