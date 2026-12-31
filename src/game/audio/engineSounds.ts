import type { EngineRecording, EngineSound } from '../vehicles'
import type { Exhaust } from '../vehicles/spec'
import type { EngineState, HitSpec, LoopSpec } from './sound'

/**
 * How much each recording is heard. Between two of them, one fades into the other as the revs climb,
 * and the same between foot down and foot up. The power stays the same: the squares add up to 1.
 */
export function mixEngine(recordings: readonly EngineRecording[], rpm: number, load: number): number[] {
  const share = (recording: EngineRecording, throttle: 'on' | 'off') => {
    const line = recordings.filter((other) => other.throttle === throttle || other.throttle === 'idle').sort((a, b) => a.rpm - b.rpm)
    const place = line.indexOf(recording)
    if (place < 0) return 0
    const [below, above] = [line[place - 1], line[place + 1]]
    if (below && rpm < recording.rpm) return Math.max(0, Math.log(rpm / below.rpm) / Math.log(recording.rpm / below.rpm))
    if (above && rpm > recording.rpm) return Math.max(0, Math.log(above.rpm / rpm) / Math.log(above.rpm / recording.rpm))
    return 1
  }
  return recordings.map((recording) => Math.sqrt(load * share(recording, 'on') + (1 - load) * share(recording, 'off')))
}

/** One loop per recording of the engine, each at the pitch of the current revs. */
export function engineSounds({ recordings }: EngineSound): LoopSpec<EngineState>[] {
  const volume = ({ load, revs }: EngineState) => 0.3 + 0.2 * revs + load * (0.3 + 0.25 * revs)
  return recordings.map((recording, i) => ({
    kind: 'loop',
    source: recording.file,
    volume: (state) => volume(state) * mixEngine(recordings, state.rpm, state.load)[i]!,
    pitch: ({ rpm }) => rpm / recording.rpm,
    isMuffled: true,
  }))
}

/** Fuel burning in the exhaust. */
export const backfireSound = ({ backfire }: Exhaust): HitSpec => ({ kind: 'hit', source: backfire.file, volume: ({ bang }) => 0.7 * bang, rest: 0.05 })
