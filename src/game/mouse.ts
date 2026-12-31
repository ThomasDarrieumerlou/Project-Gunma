import type { Look } from './controls'

/** Turns the view while a button is held on the picture of the game: the rest of the page keeps its own clicks. */
export class Mouse {
  private readonly moved = { x: 0, y: 0 }
  private readonly listeners = new AbortController()

  constructor(canvas: HTMLElement) {
    const { signal } = this.listeners
    canvas.style.cursor = 'grab'
    canvas.addEventListener('pointerdown', (event) => {
      canvas.setPointerCapture(event.pointerId)
      canvas.style.cursor = 'grabbing'
    }, { signal })
    canvas.addEventListener('lostpointercapture', () => (canvas.style.cursor = 'grab'), { signal })
    canvas.addEventListener('pointermove', (event) => {
      if (!canvas.hasPointerCapture(event.pointerId)) return
      this.moved.x += event.movementX
      this.moved.y += event.movementY
    }, { signal })
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal }) // any button turns the view
  }

  /** Pixels since the last time: to the right, and down. */
  read(): Look {
    const { x, y } = this.moved
    this.moved.x = this.moved.y = 0
    return { x, y }
  }

  dispose(): void {
    this.listeners.abort()
  }
}
