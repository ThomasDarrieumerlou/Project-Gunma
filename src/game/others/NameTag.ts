import { CanvasTexture, Sprite, SpriteMaterial, SRGBColorSpace } from 'three'

const [WIDTH, HEIGHT] = [512, 96] // pixels
const FONT = 60
const SIZE = 0.075 // of the distance: about the same on the screen, near or far
const [NEAREST, FURTHEST] = [9, 70] // metres between which that holds

/** The name of a player over their car. */
export class NameTag {
  readonly sprite: Sprite
  private readonly canvas = document.createElement('canvas')
  private readonly texture: CanvasTexture
  private text = ''

  constructor() {
    this.canvas.width = WIDTH
    this.canvas.height = HEIGHT
    this.texture = new CanvasTexture(this.canvas)
    this.texture.colorSpace = SRGBColorSpace
    this.sprite = new Sprite(new SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false, fog: false }))
    this.sprite.renderOrder = 4 // over the rain
  }

  write(text: string): void {
    if (text === this.text) return
    this.text = text
    const context = this.canvas.getContext('2d')!
    context.clearRect(0, 0, WIDTH, HEIGHT)
    context.font = `700 ${FONT}px system-ui, sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    const width = Math.min(WIDTH, context.measureText(text).width + 48)
    context.fillStyle = 'rgb(10 15 24 / 85%)'
    context.beginPath()
    context.roundRect((WIDTH - width) / 2, 6, width, HEIGHT - 12, 20)
    context.fill()
    context.fillStyle = '#f2f5fa'
    context.fillText(text, WIDTH / 2, HEIGHT / 2 + 3, WIDTH - 32)
    this.texture.needsUpdate = true
  }

  resize(distance: number): void {
    const height = SIZE * Math.min(FURTHEST, Math.max(NEAREST, distance))
    this.sprite.scale.set((height * WIDTH) / HEIGHT, height, 1)
  }

  dispose(): void {
    this.texture.dispose()
    this.sprite.material.dispose()
  }
}
