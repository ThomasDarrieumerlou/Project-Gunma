const DAY = 24
const DAY_MS = 86_400_000

/** The time and the date in the game. */
export class Clock {
  /** 0 to 24. */
  hour: number
  /** Midnight of the day, in universal time: read it with the `getUTC...` methods. */
  readonly date: Date

  /** `speed`: game minutes per real second. `date`: year-month-day. `daysPerNight`: how far the calendar goes at midnight. */
  constructor(
    start: number,
    readonly speed: number,
    date: string,
    private readonly daysPerNight = 1,
  ) {
    this.hour = start % DAY
    this.date = new Date(`${date}T00:00:00Z`)
  }

  /** Of the year, from 1. */
  get day(): number {
    return (this.date.getTime() - Date.UTC(this.date.getUTCFullYear(), 0, 1)) / DAY_MS + 1
  }

  /** `delta`: real seconds. */
  update(delta: number): void {
    this.skip((delta * this.speed) / 60)
  }

  /** Jumps ahead, in game hours. */
  skip(hours: number): void {
    const total = this.hour + hours
    const nights = Math.floor(total / DAY)
    this.hour = total % DAY
    if (nights) this.date.setUTCDate(this.date.getUTCDate() + nights * this.daysPerNight)
  }

  /** `date`: midnight of the day, in milliseconds of universal time. */
  set(hour: number, date: number): void {
    this.hour = hour
    this.date.setTime(date)
  }

  /** The same day of the next month, or the 28th. */
  skipMonth(): void {
    this.date.setUTCMonth(this.date.getUTCMonth() + 1, Math.min(28, this.date.getUTCDate()))
  }
}
