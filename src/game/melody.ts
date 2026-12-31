// The road that sings, beside the lake: the real one plays 静かな湖畔, a folk tune, to those who drive at 50 km/h.
import { roadDetails } from './roadDetails'
import { lateralOf } from './scenery/groundMarks'
import { POINT_SPACING, type Mark, type Track } from './track'

const F4 = 349.23 // Hz
/** One round: semitones above F, null for a rest, then beats. */
const TUNE: [note: number | null, beats: number][] = [
  [0, 0.75], [0, 0.25], [0, 0.75], [2, 0.25], [4, 0.75], [4, 0.25], [4, 0.75], [4, 0.25],
  [2, 0.75], [0, 0.25], [2, 0.75], [4, 0.25], [0, 0.75], [0, 0.25], [-5, 1],
  [4, 0.75], [4, 0.25], [4, 0.75], [5, 0.25], [7, 0.75], [7, 0.25], [7, 0.75], [7, 0.25],
  [5, 0.75], [4, 0.25], [5, 0.75], [7, 0.25], [4, 1], [null, 0.5], [7, 0.5],
  [4, 1], [null, 0.5], [7, 0.5], [4, 1], [null, 0.5], [7, 0.5],
  [4, 0.5], [7, 0.5], [4, 0.5], [7, 0.5], [4, 1], [null, 1],
]

/** A stretch of grooves. Metres from the start of the tune, and Hz at the right speed. */
export interface Groove {
  from: number
  to: number
  hertz: number
}

/** The whole tune, as it is cut in the road. */
export const grooves: Groove[] = (() => {
  const { beat, rounds, gap } = roadDetails.melody
  const found: Groove[] = []
  let from = 0
  for (const [note, beats] of new Array(rounds).fill(TUNE).flat() as typeof TUNE) {
    const to = from + beats * beat
    if (note !== null) found.push({ from, to: to - gap, hertz: F4 * 2 ** (note / 12) })
    from = to
  }
  return found
})()

/** Where a groove is along the road, in road points: the tune starts after the note painted on the lane. */
export const placeOf = ({ at, facing }: Pick<Mark, 'at' | 'facing'>, metres: number): number => at + (facing * (roadDetails.melody.after + metres)) / POINT_SPACING

/** Hz of the grooves under a car at this speed (m/s), 0 without any. `at`: road points from the start. Backwards, the tune is backwards too. */
export function toneAt(track: Track, at: number, lateral: number, speed: number): number {
  for (const mark of track.marks) {
    if (mark.kind !== 'melody') continue
    const metres = (at - mark.at) * mark.facing * POINT_SPACING - roadDetails.melody.after
    if (metres < 0 || metres > grooves.at(-1)!.to) continue
    if (Math.abs(lateral - lateralOf(track, mark)) > track.carriageways[mark.at]! / track.lanes[mark.at]! / 2) continue
    const groove = grooves.find(({ from, to }) => metres >= from && metres < to)
    return groove ? (groove.hertz * speed * 3.6) / roadDetails.melody.speed : 0
  }
  return 0
}
