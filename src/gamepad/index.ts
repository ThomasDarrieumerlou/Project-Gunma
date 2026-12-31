import { reactive, watch } from 'vue'
import { gameSettings } from '../gameSettings'
import { activateFocus, goBack, moveFocus } from './focus'
import { familyOf, type PadFamily } from './layout'
import { PadReader } from './PadReader'

/** For the interface: which device is in hand, and what is plugged in. */
export const inputState = reactive({
  device: 'keyboard' as 'keyboard' | 'pad',
  /** A gamepad is plugged in, and the browser knows where its buttons are. */
  isReady: false,
  isUnknown: false,
  family: 'xbox' as PadFamily,
})

const plugged = () => (navigator.getGamepads?.() ?? []).filter((pad): pad is Gamepad => !!pad?.connected)
/** The last one touched, when there are several. */
const find = () => plugged().filter(({ mapping }) => mapping === 'standard').sort((a, b) => b.timestamp - a.timestamp)[0] ?? null

/** As if it were pressed: whatever listens to the keyboard also obeys the gamepad. */
function press(code: string): void {
  const key = code.startsWith('Key') ? code.slice(3).toLowerCase() : code
  window.dispatchEvent(new KeyboardEvent('keydown', { code, key, cancelable: true }))
}

function setDevice(device: typeof inputState.device): void {
  inputState.device = device
  document.documentElement.dataset.input = device
}

export const pad = new PadReader(find, {
  press,
  move: moveFocus,
  activate: activateFocus,
  back: () => goBack() || press('Escape'),
  touched: () => setDevice('pad'),
})
watch(() => gameSettings.vibration, (isOn) => (pad.canRumble = isOn), { immediate: true })

let last = 0
let request = 0
function loop(time: number): void {
  pad.update(Math.min(0.1, (time - last) / 1000))
  last = time
  request = requestAnimationFrame(loop)
}

/** Runs only while a gamepad is plugged in. */
function refresh(): void {
  const current = find()
  inputState.isReady = !!current
  inputState.isUnknown = !current && plugged().length > 0
  if (current) inputState.family = familyOf(current.id)
  else setDevice('keyboard')
  cancelAnimationFrame(request)
  if (!current) return
  last = performance.now()
  request = requestAnimationFrame(loop)
}

/** Once, when the page starts. */
export function watchGamepads(): void {
  for (const type of ['gamepadconnected', 'gamepaddisconnected']) window.addEventListener(type, refresh)
  const isMoved = (event: Event) => !(event instanceof PointerEvent) || event.type !== 'pointermove' || !!(event.movementX || event.movementY) // the browser also sends some for a mouse at rest
  for (const type of ['keydown', 'pointerdown', 'pointermove']) {
    window.addEventListener(type, (event) => inputState.device === 'pad' && event.isTrusted && isMoved(event) && setDevice('keyboard'), { capture: true })
  }
  refresh()
}
