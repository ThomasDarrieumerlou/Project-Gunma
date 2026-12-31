import { reactive, watch } from 'vue'
import { readSetup } from './game/vehicles/setup'

const KEY = 'project-gunma:car'

function read(): unknown {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    return null // nothing readable: the car as it came
  }
}

/** What the garage made of the car. Kept from one game to the next. */
export const carSetup = reactive(readSetup(read()))
watch(carSetup, (setup) => localStorage.setItem(KEY, JSON.stringify(setup)))
