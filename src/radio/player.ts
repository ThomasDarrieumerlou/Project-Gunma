export type PlayerStatus = 'loading' | 'playing' | 'paused' | 'error'

export interface PlayerEvents {
  onStatus: (status: PlayerStatus) => void
  onTitle: (title: string) => void
}

/** Plays the music of one station. */
export interface MusicPlayer {
  play(): void
  pause(): void
  next(): void
  /** 0 to 1. */
  setVolume(volume: number): void
  dispose(): void
}
