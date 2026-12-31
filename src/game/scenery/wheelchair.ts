/** The symbol of access, in white, on a square of `size` pixels. */
export function drawWheelchair(ctx: CanvasRenderingContext2D, size: number): void {
  const unit = size / 100
  ctx.strokeStyle = ctx.fillStyle = '#f4f4f0'
  ctx.lineWidth = 7 * unit
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.arc(43 * unit, 20 * unit, 6.5 * unit, 0, 2 * Math.PI)
  ctx.fill()
  const draw = (path: [number, number][]) => {
    ctx.beginPath()
    for (const [x, y] of path) ctx.lineTo(x * unit, y * unit)
    ctx.stroke()
  }
  draw([[44, 32], [46, 56], [65, 56], [73, 78], [80, 75]])
  draw([[45, 43], [62, 43]])
  ctx.beginPath()
  ctx.arc(46 * unit, 64 * unit, 20 * unit, 0.25, 1.32 * Math.PI)
  ctx.stroke()
}
