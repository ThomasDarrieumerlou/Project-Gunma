import { LivePlayer } from './LivePlayer'
import type { MusicPlayer, PlayerEvents, PlayerStatus } from './player'
import type { Station } from './stations'
import { YouTubePlayer } from './YouTubePlayer'

export interface RadioState {
  /** Null when the radio is off. */
  station: Station | null
  title: string
  status: PlayerStatus
}

export type PlayerFactory = (station: Station, host: HTMLElement, events: PlayerEvents) => MusicPlayer

const createPlayer: PlayerFactory = ({ source }, host, events) => {
  switch (source.type) {
    case 'youtube':
      return new YouTubePlayer(host, source, events)
    case 'live':
      return new LivePlayer(source.url, events)
  }
}

/** The car radio: one dial, with "off" after the last station. Knows nothing about Vue nor about the game. */
export class Radio {
  private player: MusicPlayer | null = null
  private state: RadioState = { station: null, title: '', status: 'paused' }
  private paused = false

  constructor(
    private readonly stations: readonly Station[],
    private readonly host: HTMLElement,
    private readonly onChange: (state: RadioState) => void,
    private volume: number,
    private readonly create: PlayerFactory = createPlayer,
  ) {}

  /** Null, or an unknown station, turns the radio off. */
  tune(id: string | null): void {
    this.player?.dispose()
    this.player = null
    const station = this.stations.find((candidate) => candidate.id === id) ?? null
    this.set({ station, title: '', status: station ? 'loading' : 'paused' })
    if (!station) return
    const ifCurrent = (change: Partial<RadioState>) => this.state.station === station && this.set(change)
    this.player = this.create(station, this.host, {
      onStatus: (status) => ifCurrent({ status }),
      onTitle: (title) => ifCurrent({ title }),
    })
    this.player.setVolume(this.volume)
    if (!this.paused) this.player.play()
  }

  nextStation(): void {
    const index = this.state.station ? this.stations.indexOf(this.state.station) : -1
    this.tune(this.stations[index + 1]?.id ?? null)
  }

  nextTrack(): void {
    this.player?.next()
  }

  setVolume(volume: number): void {
    this.volume = volume
    this.player?.setVolume(volume)
  }

  setPaused(paused: boolean): void {
    this.paused = paused
    if (paused) this.player?.pause()
    else this.player?.play()
  }

  dispose(): void {
    this.player?.dispose()
  }

  private set(change: Partial<RadioState>): void {
    this.state = { ...this.state, ...change }
    this.onChange(this.state)
  }
}
