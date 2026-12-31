// What the main menu puts in the car: seats, a satnav on the dashboard, a stopwatch and a paper map on the passenger seat.
import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, TorusGeometry, Vector3, type BufferGeometry, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { painted } from '../game/scenery/painted'
import { print, write, type Draw } from '../game/scenery/stations'
import type { VehicleSpec } from '../game/vehicles/spec'

type Size = [x: number, y: number, z: number]
const COLORS = { seat: 0x2b2e35, side: 0x1f7a78, floor: 0x1b1d21, dash: 0x34373d, dark: 0x101215, metal: 0x7f858b }
const DIM = 0x9a9a9a // paper under the lamp of the cabin: white would burn
export const SATNAV = { width: 0.25, height: 0.15 }
const box = (size: Size, at: Size, color: number, lean = 0) => painted(new BoxGeometry(...size).rotateX(lean).translate(...at), color)
const merge = (shapes: BufferGeometry[]) => new Mesh(mergeGeometries(shapes)!, new MeshLambertMaterial({ vertexColors: true, dithering: true }))

export interface Cabin {
  root: Group
  /** Where the driver looks from, in the car. */
  eyes: Vector3
  /** The screen: its middle, and where it faces. */
  satnav: { at: Vector3; facing: Vector3 }
  /** Middle of the passenger seat. */
  seat: Vector3
  /** Seen through the open door only: from inside, `Cockpit` takes its place. */
  dummy: Object3D
  stopwatch: Object3D
  map: Object3D
}

export function createCabin({ dimensions: { length, width, height, groundClearance }, look: { eyes, cabin } }: VehicleSpec): Cabin {
  const root = new Group()
  const eye = new Vector3((eyes.across * width) / 2, eyes.up * height, (eyes.along - 0.5) * length)
  const floor = groundClearance + 0.06
  const cushion = eye.y - 0.62
  const seatAt = (x: number) => [
    box([0.48, 0.14, 0.52], [x, cushion - 0.07, eye.z + 0.05], COLORS.seat, 0.08),
    ...[-0.24, 0.24].map((side) => box([0.07, 0.18, 0.5], [x + side, cushion - 0.03, eye.z + 0.06], COLORS.side, 0.08)),
    box([0.46, 0.66, 0.13], [x, cushion + 0.3, eye.z + 0.4], COLORS.seat, 0.24),
    ...[-0.23, 0.23].map((side) => box([0.07, 0.5, 0.2], [x + side, cushion + 0.24, eye.z + 0.35], COLORS.side, 0.24)),
    box([0.27, 0.17, 0.1], [x, cushion + 0.72, eye.z + 0.5], COLORS.seat, 0.24),
    box([0.42, cushion - floor - 0.1, 0.44], [x, (cushion + floor) / 2 - 0.05, eye.z + 0.06], COLORS.dark),
  ]
  const half = width * 0.4
  root.add(merge([
    ...seatAt(eye.x), ...seatAt(-eye.x),
    box([2 * half, 0.03, 1.75], [0, floor, 0], COLORS.floor),
    box([2 * half, cushion + 0.35 - floor, 0.05], [0, (cushion + 0.35 + floor) / 2, eye.z + 0.63], COLORS.floor),
  ]))

  const dummy = merge([
    box([2 * half - 0.1, 0.3, 0.42], [0, eye.y - 0.36, eye.z - 0.72], COLORS.dash),
    painted(new TorusGeometry(0.18, 0.016, 8, 32).rotateX(-0.38).translate(eye.x, eye.y - 0.34, eye.z - 0.42), COLORS.dark),
    box([0.24, cushion - floor + 0.05, 0.9], [0, (cushion + floor) / 2, eye.z + 0.05], COLORS.dash),
    box([2 * half * 0.76, 0.02, 1.1], [0, cabin[1][1] * height - 0.01, eye.z], COLORS.seat),
  ])
  root.add(dummy)

  // Turned towards the driver, as if held by a sucker on the dashboard.
  const satnav = { at: new Vector3(0.015, eye.y - 0.115, eye.z - 0.62), facing: new Vector3(0.36, 0.22, 1).normalize() }
  const device = new Group()
  device.position.copy(satnav.at)
  device.lookAt(satnav.at.clone().add(satnav.facing))
  const { width: wide, height: tall } = SATNAV
  device.add(merge([box([wide + 0.022, tall + 0.022, 0.018], [0, 0, -0.011], COLORS.dark), box([0.03, 0.12, 0.03], [0, -tall / 2 - 0.05, -0.02], COLORS.dark)]))
  device.add(new Mesh(new PlaneGeometry(wide, tall), new MeshBasicMaterial({ map: print(500, 300, drawSatnav) })))
  root.add(device)

  const seat = new Vector3(-eye.x, cushion, eye.z + 0.02)
  const stopwatch = new Group()
  stopwatch.add(merge([
    painted(new CylinderGeometry(0.078, 0.078, 0.026, 36), COLORS.metal),
    painted(new CylinderGeometry(0.014, 0.014, 0.03, 12).rotateX(Math.PI / 2).translate(0, 0, -0.09), COLORS.metal),
    painted(new CylinderGeometry(0.02, 0.02, 0.014, 12).rotateX(Math.PI / 2).translate(0, 0, -0.108), COLORS.dark),
    ...[-0.6, 0.6].map((turn) => painted(new CylinderGeometry(0.009, 0.009, 0.024, 10).rotateX(Math.PI / 2).translate(0, 0, -0.088).rotateY(turn), COLORS.metal)),
    painted(new TorusGeometry(0.03, 0.005, 8, 20).rotateX(Math.PI / 2).translate(0, 0, -0.142), COLORS.metal),
  ]), new Mesh(new CylinderGeometry(0.069, 0.069, 0.002, 36).rotateY(Math.PI / 2).translate(0, 0.0145, 0), [new MeshLambertMaterial({ color: COLORS.dark }), new MeshLambertMaterial({ color: DIM, map: print(256, 256, drawStopwatch) }), new MeshLambertMaterial({ color: COLORS.dark })]))

  // Both are read from the seat of the driver: turned that way, side by side.
  const turn = 1.2
  const [aside, ahead] = [Math.cos(turn), -Math.sin(turn)]
  const lay = (thing: Object3D, side: number, up: number) => {
    thing.position.copy(seat).add(new Vector3(0.03 + side * 0.12 * aside, up, side * 0.12 * ahead))
    thing.rotation.y = turn - side * 0.14
  }
  lay(stopwatch, -1, 0.026)

  // Half unfolded: four panels, up and down.
  const map = new Group()
  const picture = new MeshLambertMaterial({ color: DIM, map: print(480, 360, drawMap), side: 2 })
  for (let i = 0; i < 4; i++) {
    const panel = new PlaneGeometry(0.054, 0.17).rotateX(-Math.PI / 2)
    const uv = panel.getAttribute('uv')
    for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 4)
    map.add(new Mesh(panel.rotateZ(i % 2 ? -0.3 : 0.3).translate((i - 1.5) * 0.052, 0.012, 0), picture))
  }
  lay(map, 1, 0.014)
  root.add(stopwatch, map)
  return { root, eyes: eye, satnav, seat, dummy, stopwatch, map }
}

const drawSatnav: Draw = (ctx, width, height) => {
  ctx.fillStyle = '#0d1a22'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#2f8f8a'
  ctx.lineWidth = 9
  ctx.beginPath()
  ctx.moveTo(40, 260)
  ctx.bezierCurveTo(180, 250, 90, 120, 240, 150)
  ctx.bezierCurveTo(380, 180, 330, 40, 460, 50)
  ctx.stroke()
  ctx.fillStyle = '#ffb03b'
  ctx.beginPath()
  ctx.arc(240, 150, 14, 0, 2 * Math.PI)
  ctx.fill()
}

const drawStopwatch: Draw = (ctx, width) => {
  const middle = width / 2
  ctx.fillStyle = '#f6f4ec'
  ctx.fillRect(0, 0, width, width)
  ctx.strokeStyle = '#202326'
  for (let i = 0; i < 60; i++) {
    const angle = (Math.PI * i) / 30
    ctx.lineWidth = i % 5 ? 2 : 6
    ctx.beginPath()
    ctx.moveTo(middle + Math.cos(angle) * middle * 0.94, middle + Math.sin(angle) * middle * 0.94)
    ctx.lineTo(middle + Math.cos(angle) * middle * (i % 5 ? 0.88 : 0.82), middle + Math.sin(angle) * middle * (i % 5 ? 0.88 : 0.82))
    ctx.stroke()
  }
  for (let i = 1; i <= 4; i++) write(ctx, `${i * 15}`, middle + Math.sin((Math.PI * i) / 2) * middle * 0.64, middle - Math.cos((Math.PI * i) / 2) * middle * 0.64, 32, '#202326')
  ctx.strokeStyle = '#c8361c'
  ctx.lineWidth = 7
  ctx.beginPath()
  ctx.moveTo(middle - 18, middle + 26)
  ctx.lineTo(middle + 44, middle - 66)
  ctx.stroke()
}

const drawMap: Draw = (ctx, width, height) => {
  ctx.fillStyle = '#dfe6c8'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#b9c49a'
  ctx.lineWidth = 2
  for (let i = 1; i < 9; i++) {
    ctx.beginPath()
    ctx.ellipse(170, 190, 26 * i, 19 * i, 0.4, 0, 2 * Math.PI)
    ctx.ellipse(380, 110, 17 * i, 13 * i, -0.3, 0, 2 * Math.PI)
    ctx.stroke()
  }
  ctx.fillStyle = '#7fb6d6'
  ctx.beginPath()
  ctx.ellipse(168, 186, 34, 20, 0.4, 0, 2 * Math.PI)
  ctx.fill()
  for (const [color, size] of [['#c98a12', 13], ['#fbd35c', 8]] as const) {
    ctx.strokeStyle = color
    ctx.lineWidth = size
    ctx.beginPath()
    ctx.moveTo(0, 300)
    ctx.bezierCurveTo(90, 330, 70, 210, 150, 240)
    ctx.bezierCurveTo(260, 280, 220, 130, 310, 170)
    ctx.bezierCurveTo(400, 210, 370, 60, 480, 40)
    ctx.stroke()
  }
}
