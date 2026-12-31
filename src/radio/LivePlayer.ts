import type { MusicPlayer, PlayerEvents } from './player'

/** Plays a web radio, live: no track to skip, and a pause leaves the broadcast rather than falling behind it. */
export class LivePlayer implements MusicPlayer {
  private readonly audio = new Audio()
  private isWanted = false

  constructor(
    private readonly url: string,
    private readonly events: PlayerEvents,
  ) {
    this.audio.preload = 'none'
    this.audio.onplaying = () => this.tell('playing')
    this.audio.onwaiting = () => this.tell('loading')
    this.audio.onerror = this.audio.onended = () => this.tell('error')
  }

  play(): void {
    if (this.isWanted) return
    this.isWanted = true
    this.tell('loading')
    this.audio.src = this.url
    // A refusal to play before any click. The other failures come through `onerror`.
    this.audio.play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'NotAllowedError') this.pause()
    })
  }

  pause(): void {
    this.isWanted = false
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load() // closes the connection
    this.events.onStatus('paused')
  }

  next(): void {}

  setVolume(volume: number): void {
    this.audio.volume = volume
  }

  dispose(): void {
    this.pause()
  }

  /** Closing the connection has its own events: they say nothing about the station. */
  private tell(status: 'loading' | 'playing' | 'error'): void {
    if (this.isWanted) this.events.onStatus(status)
  }
}
