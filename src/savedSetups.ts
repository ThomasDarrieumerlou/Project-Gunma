import { reactive, watch } from 'vue'
import { readSetup, type Mechanics } from './game/vehicles/setup'

const KEY = 'project-gunma:setups'
export const MOST_SETUPS = 6

export type SavedSetup = Mechanics & { name: string }

/** What was saved, without what makes no sense. */
export function readSetups(saved: unknown): SavedSetup[] {
  if (!Array.isArray(saved)) return []
  return saved.slice(0, MOST_SETUPS).flatMap((entry: Partial<SavedSetup> | null) => {
    if (typeof entry?.name !== 'string') return []
    const { tyres, tuning } = readSetup(entry)
    return [{ name: entry.name, tyres, tuning }]
  })
}

function read(): unknown {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    return null // nothing readable: none saved
  }
}

/** Settings the player keeps, for any map. */
export const savedSetups = reactive(readSetups(read()))
watch(savedSetups, (setups) => localStorage.setItem(KEY, JSON.stringify(setups)))

/** Under the first free number: a gamepad cannot type a name. */
export function saveSetup({ tyres, tuning }: Mechanics): void {
  if (savedSetups.length >= MOST_SETUPS) return
  let number = 1
  while (savedSetups.some(({ name }) => name === `Réglage ${number}`)) number++
  savedSetups.push({ name: `Réglage ${number}`, tyres, tuning: { ...tuning } })
}
