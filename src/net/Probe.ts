const SIZE = 40 // bytes, about what the state of a car takes
const LOST = 1000 // milliseconds without an answer

export interface ProbeReading {
  sent: number
  /** Shares from 0 to 1, there and back. */
  lost: number
  /** Milliseconds there and back: usual, and for one message out of 20 at least. */
  usual: number
  slow: number
}

/** Measures a connection: numbered messages that the other side sends back. */
export class Probe {
  private readonly waiting = new Map<number, number>()
  private readonly times: number[] = []
  private next = 0
  private lost = 0
  /** Messages in a row without an answer. */
  missed = 0

  constructor(private readonly send: (data: ArrayBuffer) => void) {}

  ask(now: number): void {
    for (const [id, since] of this.waiting) {
      if (now - since < LOST) break // in the order they left
      this.waiting.delete(id)
      this.lost++
      this.missed++
    }
    const view = new DataView(new ArrayBuffer(SIZE))
    view.setUint32(1, this.next)
    this.waiting.set(this.next++, now)
    this.send(view.buffer)
  }

  receive(data: ArrayBuffer, now: number): void {
    if (data.byteLength !== SIZE) return
    const view = new DataView(data)
    if (view.getUint8(0) === 0) {
      view.setUint8(0, 1) // an answer
      return this.send(data)
    }
    const id = view.getUint32(1)
    this.missed = 0
    const since = this.waiting.get(id)
    if (since === undefined) return
    this.waiting.delete(id)
    this.times.push(now - since)
  }

  get reading(): ProbeReading | null {
    const sorted = this.times.toSorted((a, b) => a - b)
    if (!sorted.length) return null
    const at = (share: number) => sorted[Math.floor((sorted.length - 1) * share)]!
    return { sent: this.next, lost: this.lost / (this.lost + sorted.length), usual: at(0.5), slow: at(0.95) }
  }
}
