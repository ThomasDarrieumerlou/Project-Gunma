import { reactive, watch } from 'vue'

export interface AudioSettings {
  /** Volumes from 0 to 1. */
  effects: number
  music: number
  /** The station to find again next time. Null: radio off. */
  station: string | null
}

const KEY = 'project-gunma:audio'
const DEFAULTS: AudioSettings = { effects: 0.7, music: 0.5, station: 'eurobeat' }

function read(): AudioSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AudioSettings>
    const volume = (value: unknown, fallback: number) => (typeof value === 'number' && value >= 0 && value <= 1 ? value : fallback)
    return {
      effects: volume(saved.effects, DEFAULTS.effects),
      music: volume(saved.music, DEFAULTS.music),
      station: saved.station === undefined ? DEFAULTS.station : saved.station,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

/** Shared by the whole interface, and kept from one game to the next. */
export const audioSettings = reactive(read())
watch(audioSettings, (settings) => localStorage.setItem(KEY, JSON.stringify(settings)))
