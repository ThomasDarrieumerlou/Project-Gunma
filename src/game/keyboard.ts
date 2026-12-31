import type { Controls } from './car'

// Physical key positions, so WASD is ZQSD on a French keyboard.
const KEYS = {
  throttle: ['ArrowUp', 'KeyW'],
  brake: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  handbrake: ['Space'],
}
const HANDLED = new Set(Object.values(KEYS).flat())

export class Keyboard {
  private enabled = true
  private readonly pressed = new Set<string>()
  private readonly listeners = new AbortController()

  constructor(actions: Record<string, () => void>) {
    const { signal } = this.listeners
    window.addEventListener(
      'keydown',
      (event) => {
        if (!this.enabled) return
        if (event.ctrlKey || event.metaKey || event.altKey) return
        if (HANDLED.has(event.code)) {
          event.preventDefault() // arrows and space would scroll the page
          this.pressed.add(event.code)
        } else if (!event.repeat) {
          actions[event.code]?.()
        }
      },
      { signal },
    )
    window.addEventListener('keyup', (event) => this.pressed.delete(event.code), { signal })
    window.addEventListener('blur', () => this.pressed.clear(), { signal })
  }

  /** Disabled, it leaves every key to the page. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    this.pressed.clear()
  }

  read(): Controls {
    const down = (codes: string[]) => (codes.some((code) => this.pressed.has(code)) ? 1 : 0)
    return {
      throttle: down(KEYS.throttle),
      brake: down(KEYS.brake),
      steer: down(KEYS.left) - down(KEYS.right),
      handbrake: down(KEYS.handbrake) === 1,
    }
  }

  dispose(): void {
    this.listeners.abort()
  }
}
