/** Frequencies of the welcome of the shop: a tune of our own. Then seconds between two notes. */
const WELCOME = { notes: [659, 880, 740, 988, 1175], every: 0.19 }

/** Doors, lamps and bell of the main menu, all made on the spot: no file to load. The engine is that of the car. */
export class HomeSounds {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null

  constructor(private volume: number) {}

  /** Browsers stay silent until the player has pressed something: to call then. */
  start(): void {
    if (this.context) return
    const context = (this.context = new AudioContext())
    this.master = new GainNode(context, { gain: this.volume })
    this.master.connect(context.destination)
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
    const samples = this.noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1
  }

  setVolume(volume: number): void {
    this.volume = volume
    this.master?.gain.setTargetAtTime(volume, this.context!.currentTime, 0.03)
  }

  welcome(): void {
    WELCOME.notes.forEach((hertz, i) => {
      const at = i * WELCOME.every
      this.tone(hertz, at, 1.1, 0.16)
      this.tone(hertz * 3, at, 0.3, 0.025) // the metal of the bell
    })
  }

  shutter(seconds: number): void {
    this.rush(0, seconds, 420, 0.32)
    for (let at = 0; at < seconds; at += 0.075) this.rush(at, 0.045, 1500 + 500 * Math.random(), 0.2)
    this.thud(seconds, 70, 0.5)
  }

  slide(seconds: number): void {
    this.rush(0, seconds, 900, 0.09)
    this.thud(seconds, 110, 0.12)
  }

  openCar(): void {
    this.rush(0, 0.03, 2600, 0.4)
    this.thud(0.05, 140, 0.25)
    this.rush(0.12, 0.35, 500, 0.05)
  }

  shutCar(): void {
    this.thud(0, 75, 0.8)
    this.rush(0, 0.07, 700, 0.45)
    this.rush(0.05, 0.03, 2400, 0.15)
  }

  /** Tubes that start: two tries, then the hum. */
  tubes(): void {
    for (const at of [0, 0.22, 0.5]) this.rush(at, 0.02, 4000, 0.25)
    this.tone(100, 0.5, 1.6, 0.03)
  }

  pick(): void {
    this.rush(0, 0.025, 3000, 0.18)
    this.thud(0, 300, 0.08)
  }

  /** The engine starts, from the recording of the car. */
  async ignite(source: string): Promise<void> {
    const { context, master } = this
    if (!context || !master) return
    for (let i = 0; i < 5; i++) this.rush(i * 0.11, 0.09, 260, 0.5)
    try {
      const buffer = await context.decodeAudioData(await (await fetch(source)).arrayBuffer())
      const at = context.currentTime + 0.45
      const gain = new GainNode(context, { gain: 0 })
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(0.9, at + 0.1)
      gain.gain.setTargetAtTime(0.45, at + 0.3, 0.2)
      const player = new AudioBufferSourceNode(context, { buffer, loop: true, playbackRate: 1.5 })
      player.playbackRate.setTargetAtTime(1, at + 0.15, 0.25)
      player.connect(gain).connect(master)
      player.start(at)
    } catch (error) {
      if (context.state !== 'closed') console.error('Engine not heard', error) // the game starts without it
    }
  }

  dispose(): void {
    void this.context?.close()
    this.context = null
  }

  private tone(hertz: number, after: number, seconds: number, loudness: number): void {
    const { context, master } = this
    if (!context || !master) return
    const at = context.currentTime + after
    const gain = new GainNode(context, { gain: 0 })
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(loudness, at + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
    const player = new OscillatorNode(context, { frequency: hertz })
    player.connect(gain).connect(master)
    player.start(at)
    player.stop(at + seconds)
  }

  private thud(after: number, hertz: number, loudness: number): void {
    this.tone(hertz, after, 0.22, loudness)
    this.tone(hertz * 1.6, after, 0.09, loudness / 2)
  }

  /** Breath of noise around a pitch. */
  private rush(after: number, seconds: number, hertz: number, loudness: number): void {
    const { context, master, noise } = this
    if (!context || !master) return
    const at = context.currentTime + after
    const gain = new GainNode(context, { gain: 0 })
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(loudness, at + Math.min(0.06, seconds / 4))
    gain.gain.linearRampToValueAtTime(0, at + seconds)
    const player = new AudioBufferSourceNode(context, { buffer: noise, loop: true })
    player.connect(new BiquadFilterNode(context, { type: 'bandpass', frequency: hertz, Q: 0.7 })).connect(gain).connect(master)
    player.start(at, Math.random())
    player.stop(at + seconds)
  }
}
