import type { MusicPlayer, PlayerEvents } from './player'

/** The part of the YouTube IFrame API used here. https://developers.google.com/youtube/iframe_api_reference */
interface Player {
  playVideo(): void
  pauseVideo(): void
  nextVideo(): void
  playVideoAt(index: number): void
  setShuffle(on: boolean): void
  setLoop(on: boolean): void
  setVolume(percent: number): void
  getPlaylist(): string[] | null
  getVideoData(): { title: string }
  destroy(): void
}
interface PlayerOptions {
  host: string
  width: string
  height: string
  playerVars: Record<string, string | number>
  events: { onReady: () => void; onStateChange: (event: { data: number }) => void; onError: () => void }
}
interface YouTube {
  Player: new (element: HTMLElement, options: PlayerOptions) => Player
}
declare global {
  interface Window {
    YT?: YouTube
    onYouTubeIframeAPIReady?: () => void
  }
}

const [PLAYING, PAUSED] = [1, 2]

let api: Promise<YouTube> | undefined

function loadApi(): Promise<YouTube> {
  api ??= new Promise<YouTube>((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!)
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => {
      script.remove()
      api = undefined // so that the next try starts again
      reject(new Error('YouTube is out of reach'))
    }
    document.head.append(script)
  })
  return api
}

/** Plays a playlist in the official player, which must stay visible. */
export class YouTubePlayer implements MusicPlayer {
  private player: Player | null = null
  private isReady = false
  private isDisposed = false
  private isWanted = false
  private volume = 1
  private failures = 0

  constructor(
    host: HTMLElement,
    private readonly source: { playlist: string; shuffle: boolean },
    private readonly events: PlayerEvents,
  ) {
    void this.create(host)
  }

  play(): void {
    this.isWanted = true
    if (this.isReady) this.player!.playVideo()
  }

  pause(): void {
    this.isWanted = false
    if (this.isReady) this.player!.pauseVideo()
  }

  next(): void {
    if (this.isReady) this.player!.nextVideo()
  }

  setVolume(volume: number): void {
    this.volume = volume
    if (this.isReady) this.player!.setVolume(Math.round(volume * 100))
  }

  dispose(): void {
    this.isDisposed = true
    this.player?.destroy()
  }

  private async create(host: HTMLElement): Promise<void> {
    this.events.onStatus('loading')
    try {
      const { Player } = await loadApi()
      if (this.isDisposed) return
      const element = document.createElement('div') // the API replaces it with its frame
      host.append(element)
      this.player = new Player(element, {
        host: 'https://www.youtube-nocookie.com',
        width: '100%',
        height: '100%',
        // The keyboard is for driving.
        playerVars: { listType: 'playlist', list: this.source.playlist, disablekb: 1, playsinline: 1, rel: 0 },
        events: {
          onReady: () => this.onReady(),
          onStateChange: ({ data }) => this.onState(data),
          onError: () => this.onError(),
        },
      })
    } catch (error) {
      console.warn('Radio', error)
      if (!this.isDisposed) this.events.onStatus('error')
    }
  }

  private onReady(): void {
    if (this.isDisposed) return
    this.isReady = true
    const player = this.player!
    player.setVolume(Math.round(this.volume * 100))
    player.setLoop(true)
    if (!this.isWanted) return
    if (this.source.shuffle) {
      player.setShuffle(true)
      player.playVideoAt(0) // the first of the shuffled order
    } else player.playVideo()
  }

  private onState(state: number): void {
    if (state === PLAYING) {
      this.failures = 0
      if (!this.isWanted) return this.player!.pauseVideo() // it was still loading when the game paused
      this.events.onTitle(this.player!.getVideoData().title)
      this.events.onStatus('playing')
    } else if (state === PAUSED) this.events.onStatus('paused')
  }

  /** A video can be removed or blocked in a country: on to the next, unless they all are. */
  private onError(): void {
    this.failures++
    if (this.failures >= (this.player?.getPlaylist()?.length ?? 1)) this.events.onStatus('error')
    else this.next()
  }
}
