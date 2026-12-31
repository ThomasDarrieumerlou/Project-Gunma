import { roadDetails } from './roadDetails.ts'
import type { MarkKind } from './track'

/**
 * What is painted on the lanes in Japan. To add one: its kind in `MarkKind`, its drawing here, and where it goes in
 * scripts/build-map/marks.mjs. Shapes and sizes of the 止まれ, of the arrows, of the crosses and of the slowing bars come from the
 * drawings of the police (交通規制基準 and 法定外表示の設置指針). The curves of the digits are ours.
 */
export interface GroundMark {
  /** Metres across and along the lane. */
  width: number
  length: number
  color: 'white' | 'yellow' | 'red' | 'iron'
  /** From one side of the lane to the other. `width` is then the least. */
  fills?: true
  /** Draws in centimetres, as the driver reads it: the far end is at the top. */
  draw: (ctx: CanvasRenderingContext2D) => void
}

type Point = [x: number, y: number]

const fill = (ctx: CanvasRenderingContext2D, ...shapes: Point[][]) => {
  for (const shape of shapes) {
    ctx.beginPath()
    for (const point of shape) ctx.lineTo(...point)
    ctx.closePath()
    ctx.fill()
  }
}
const box = (x: number, y: number, width: number, height: number): Point[] => [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]
const stroke = (ctx: CanvasRenderingContext2D, path: string, width: number) => {
  ctx.lineWidth = width
  ctx.stroke(new Path2D(path))
}

/** 止, ま and れ, each 80 cm wide and 2.4 m long, 1 m apart. */
const STOP: ((ctx: CanvasRenderingContext2D) => void)[] = [
  (ctx) => fill(ctx, box(32, 0, 17, 240), box(8, 82, 17, 150), box(40, 60, 40, 30), box(0, 210, 80, 30)),
  (ctx) => {
    fill(ctx, box(32, 0, 17, 215), box(0, 36, 80, 30), box(0, 94, 80, 30))
    stroke(ctx, 'M40,160 C6,160 8,190 8,200 C8,240 40,240 40,205', 17)
    fill(ctx, [[40, 150], [54, 150], [80, 235], [62, 240]])
  },
  (ctx) => fill(ctx, box(32, 0, 17, 240), box(0, 48, 40, 30), [[32, 90], [32, 130], [14, 200], [0, 200]], [[49, 60], [66, 30], [80, 30], [80, 200], [63, 200], [63, 66], [49, 92]], [[63, 190], [80, 190], [80, 215], [70, 238], [60, 225]]),
]

/** On a square of 50 x 167, stretched three times: a driver reads them from very low. */
const DIGITS: Record<string, string> = {
  0: 'M25,7 C37,7 43,20 43,45 L43,122 C43,147 37,160 25,160 C13,160 7,147 7,122 L7,45 C7,20 13,7 25,7 Z',
  1: 'M12,40 L27,12 L27,167',
  2: 'M7,45 C7,20 13,7 25,7 C37,7 43,20 43,45 C43,75 7,130 7,160 L50,160',
  3: 'M7,38 C7,18 13,7 25,7 C37,7 43,20 43,42 C43,65 37,78 20,78 C37,78 43,92 43,118 C43,147 37,160 25,160 C13,160 7,148 7,128',
  4: 'M34,167 L34,10 L8,118 L50,118',
  5: 'M46,7 L12,7 L9,78 C14,66 20,63 26,63 C38,63 43,80 43,110 C43,147 37,160 25,160 C13,160 7,148 7,128',
  6: 'M42,36 C41,18 36,7 25,7 C13,7 7,20 7,50 L7,120 C7,147 13,160 25,160 C37,160 43,147 43,117 C43,88 37,74 25,74 C14,74 7,88 7,110',
  7: 'M4,7 L43,7 C30,60 22,110 20,167',
  8: 'M25,7 C37,7 42,20 42,42 C42,64 36,78 25,78 C14,78 8,64 8,42 C8,20 13,7 25,7 Z M25,78 C37,78 43,92 43,118 C43,147 37,160 25,160 C13,160 7,147 7,118 C7,92 13,78 25,78 Z',
  9: 'M43,57 C43,80 37,93 25,93 C13,93 7,80 7,50 C7,20 13,7 25,7 C37,7 43,20 43,47 L43,117 C43,147 37,160 25,160 C14,160 9,149 8,131',
}

const limit = (text: string): GroundMark => ({
  width: text.length * 0.7 - 0.2,
  length: 5,
  color: 'yellow',
  draw: (ctx) => {
    ctx.scale(1, 500 / 167)
    for (const digit of text) {
      stroke(ctx, DIGITS[digit]!, 14)
      ctx.translate(70, 0)
    }
  },
})

/** Metres from the middle of an arrow to the tip of a turn. */
const TURN = 45
/** An arrow of the lanes, 5 m long. `ahead` breaks its tail: the choice comes further on. */
const arrow = (turns: string, isAhead: boolean): GroundMark => ({
  width: 1.3,
  length: 5,
  color: 'white',
  draw: (ctx) => {
    const [middle, half] = [65, 7.5]
    const goesOn = turns.includes('s')
    if (goesOn) fill(ctx, [[middle, 0], [middle + 22.5, 220], [middle - 22.5, 220]])
    const top = goesOn ? 260 : 110 // where a turn leaves the tail
    for (const [turn, side] of [['l', -1], ['r', 1]] as const) {
      if (!turns.includes(turn)) continue
      const at = (x: number, y: number): Point => [middle + side * x, top + y]
      fill(ctx, [at(half, -110), at(TURN, 0), at(half, 110)].map(([x, y]): Point => [x + side * 12, y]), [at(-half, 95), at(-half, 40), at(20, -25), at(20, 25), at(half, 60), at(half, 95)])
    }
    const tail = goesOn ? 220 : top + 90
    if (!isAhead) return fill(ctx, box(middle - half, tail, 2 * half, 500 - tail))
    const from = goesOn && turns.length === 1 ? 250 : top + 110
    fill(ctx, box(middle - half, tail, 2 * half, from - tail))
    for (let y = from + 40; y < 500; y += 90) fill(ctx, box(middle - half, y, 2 * half, Math.min(50, 500 - y)))
  },
})
const arrows = (...turns: string[]) => Object.fromEntries(turns.flatMap((turn) => [[`arrow-${turn}`, arrow(turn, false)], [`ahead-${turn}`, arrow(turn, true)]]))

/** Where streets without a centre line meet: bars of 30 cm. */
const cross = (...sides: (-1 | 1)[]): GroundMark => ({
  width: 1.8,
  length: 1.8,
  color: 'white',
  draw: (ctx) => fill(ctx, box(75, 0, 30, 180), ...sides.map((side) => box(side < 0 ? 0 : 90, 75, 90, 30))),
})

const MARKS: Record<string, GroundMark> = {
  stop: {
    width: 0.8,
    length: 9.2,
    color: 'white',
    draw: (ctx) => {
      for (const letter of STOP) {
        letter(ctx)
        ctx.translate(0, 340)
      }
    },
  },
  /** A crossing without lights is close. */
  'crossing-ahead': {
    width: 1.5,
    length: 5,
    color: 'white',
    draw: (ctx) => {
      ctx.beginPath()
      for (const inset of [0, 1]) {
        const [x, y] = [inset * 24, inset * 80]
        const corners: Point[] = [[75, y], [150 - x, 250], [75, 500 - y], [x, 250]]
        ctx.moveTo(...corners[0]!)
        for (const corner of corners.slice(1)) ctx.lineTo(...corner)
        ctx.closePath()
      }
      ctx.fill('evenodd')
    },
  },
  ...arrows('s', 'l', 'r', 'sl', 'sr', 'lr', 'slr'),
  cross: cross(-1, 1),
  'cross-l': cross(-1),
  'cross-r': cross(1),
  /** Bars along both sides of the lane: slow down, a hairpin. */
  slow: {
    width: 2.1,
    length: 6,
    color: 'white',
    draw: (ctx) => {
      for (let y = 0; y < 600; y += 200) fill(ctx, [[0, y + 30], [30, y], [30, y + 110], [0, y + 140]], [[210, y + 30], [180, y], [180, y + 110], [210, y + 140]])
    },
  },
  /** One of the lines across the lane, on the way to a hairpin. */
  bar: { width: 2.2, length: 0.3, color: 'white', fills: true, draw: (ctx) => fill(ctx, box(0, 0, 220, 30)) },
  /** Rough red asphalt, down a hairpin. */
  grip: { width: 2.2, length: 2, color: 'red', fills: true, draw: (ctx) => fill(ctx, box(0, 0, 220, 200)) },
  /** Iron lid of a sewer, between the wheels or under them. What is not drawn is hollow. */
  cover: {
    width: 2 * roadDetails.covers.radius,
    length: 2 * roadDetails.covers.radius,
    color: 'iron',
    draw: (ctx) => {
      const middle = 100 * roadDetails.covers.radius
      ctx.lineWidth = 3
      for (const radius of [middle - 2, middle - 8, middle - 15, middle - 22]) {
        ctx.beginPath()
        ctx.arc(middle, middle, radius, 0, 2 * Math.PI)
        ctx.stroke()
      }
      for (let k = 0; k < 12; k++) {
        const [x, y] = [Math.cos((k * Math.PI) / 6), Math.sin((k * Math.PI) / 6)]
        ctx.beginPath()
        ctx.moveTo(middle + 6 * x, middle + 6 * y)
        ctx.lineTo(middle + (middle - 8) * x, middle + (middle - 8) * y)
        ctx.stroke()
      }
    },
  },
  /** The road plays a tune under the wheels. */
  melody: {
    width: 1.4,
    length: 3.5,
    color: 'white',
    draw: (ctx) => {
      fill(ctx, box(40, 30, 14, 250), box(116, 0, 14, 250), [[40, 30], [130, 0], [130, 60], [40, 90]])
      for (const [x, y] of [[29, 285], [105, 255]] as const) {
        ctx.beginPath()
        ctx.ellipse(x, y, 25, 55, 0, 0, 2 * Math.PI)
        ctx.fill()
      }
    },
  },
}

export function groundMark(kind: MarkKind): GroundMark {
  const mark = kind.startsWith('limit-') ? limit(kind.slice(6)) : MARKS[kind]
  if (!mark) throw new Error(`Unknown ground mark: ${kind}`)
  return mark
}
