// The station of the main menu: its forecourt, a garage and a shop one can enter.
import { BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, TorusGeometry, type BufferGeometry, type Material, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { painted } from '../game/scenery/painted'
import { drawSign, print, write, type Draw } from '../game/scenery/stations'
import { homeSettings } from './settings'
import type { GarageRoom } from './views'

type Size = [x: number, y: number, z: number]
const { colors, building, garage, shop, canopy } = homeSettings
const plain = () => new MeshLambertMaterial({ vertexColors: true, dithering: true })
const box = (size: Size, at: Size, color: number) => painted(new BoxGeometry(...size).translate(...at), color)
/** Upright, along y unless `isLying`. */
const rod = (radius: number, length: number, at: Size, color: number, isLying = false) => painted(new CylinderGeometry(radius, radius, length, 14).rotateX(isLying ? Math.PI / 2 : 0).translate(...at), color)
const merge = (shapes: BufferGeometry[], material: Material) => new Mesh(mergeGeometries(shapes)!, material)
/** A picture that shines by itself: read at any hour. */
const board = (width: number, height: number, pixels: number, draw: Draw) => new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: print(Math.round(width * pixels), Math.round(height * pixels), draw) }))
const placed = <Thing extends Object3D>(thing: Thing, at: Size, turn = 0): Thing => {
  thing.position.set(...at)
  thing.rotation.y = turn
  return thing
}

export interface Building {
  root: Group
  /** Goes up as it rolls: `scale.y` from 1 to nearly 0. */
  shutter: Object3D
  /** The two panes of the shop, left then right. */
  panes: [Object3D, Object3D]
  /** What to press in the garage. */
  rooms: Record<GarageRoom, Object3D>
  /** Tubes of the garage, dark until someone comes in. */
  tubes: MeshBasicMaterial
}

/** A wall along x with an opening, from the ground to the roof. */
function wallWithDoor(left: number, right: number, door: { at: number; width: number; height: number }): BufferGeometry[] {
  const { front, height, wall } = building
  const [from, to] = [door.at - door.width / 2, door.at + door.width / 2]
  return [
    box([from - left, height, wall], [(left + from) / 2, height / 2, front], colors.wall),
    box([right - to, height, wall], [(to + right) / 2, height / 2, front], colors.wall),
    box([door.width, height - door.height, wall], [door.at, (height + door.height) / 2, front], colors.wall),
  ]
}

export function createBuilding(): Building {
  const root = new Group()
  const { front, height, wall } = building
  const wide = garage.right - shop.left
  const middle = (garage.right + shop.left) / 2
  const deep = (back: number) => front - back

  // The shop front: a low wall, windows, and the opening of its door.
  const { door } = shop
  const [doorFrom, doorTo] = [door.at - door.width / 2, door.at + door.width / 2]
  const windows = [[shop.left + 0.5, doorFrom - 0.35], [doorTo + 0.35, shop.right - 0.7]] as const
  const shell: BufferGeometry[] = [
    ...wallWithDoor(garage.left, garage.right, garage.door),
    box([wide, height - door.height, wall], [middle, (height + door.height) / 2, front - 0.001], colors.wall),
    ...windows.map(([a, b]) => box([b - a, 0.7, wall], [(a + b) / 2, 0.35, front], colors.wall)),
    ...[shop.left + 0.25, doorFrom - 0.175, doorTo + 0.175, shop.right - 0.35].map((x, i) => box([[0.5, 0.35, 0.35, 0.7][i]!, height, wall], [x, height / 2, front], colors.wall)),
    // Sides, back and the wall between both rooms.
    box([wall, height, deep(shop.back)], [shop.left, height / 2, (front + shop.back) / 2], colors.wall),
    box([wall, height, deep(garage.back)], [garage.left, height / 2, (front + garage.back) / 2], colors.inside),
    box([wall, height, deep(garage.back)], [garage.right, height / 2, (front + garage.back) / 2], colors.inside),
    box([garage.right - garage.left, height, wall], [(garage.left + garage.right) / 2, height / 2, garage.back], colors.inside),
    box([shop.right - shop.left, height, wall], [(shop.left + shop.right) / 2, height / 2, shop.back], colors.inside),
    // Floors, a little above the forecourt, then the roof and its band.
    box([garage.right - garage.left, 0.04, deep(garage.back)], [(garage.left + garage.right) / 2, 0, (front + garage.back) / 2], colors.floor),
    box([shop.right - shop.left, 0.05, deep(shop.back)], [(shop.left + shop.right) / 2, 0, (front + shop.back) / 2], colors.roof),
    box([wide + 0.5, 0.18, deep(garage.back) + 0.9], [middle, height + 0.09, (front + garage.back) / 2], colors.roof),
    box([wide + 0.52, 0.85, 0.12], [middle, height - 0.32, front + 0.42], colors.band),
    box([wide + 0.54, 0.07, 0.14], [middle, height + 0.1, front + 0.42], colors.cream),
    // Frames of the windows.
    ...windows.flatMap(([a, b]) => [a, (a + b) / 2, b].map((x) => box([0.06, door.height - 0.7, 0.08], [x, (door.height + 0.7) / 2, front + 0.04], colors.dark))),
    ...[doorFrom, doorTo].map((x) => box([0.07, door.height, 0.24], [x, door.height / 2, front], colors.dark)),
    ...[garage.door.at - garage.door.width / 2, garage.door.at + garage.door.width / 2].map((x) => box([0.12, garage.door.height, 0.28], [x, garage.door.height / 2, front], colors.steel)),
    box([garage.door.width + 0.3, 0.34, 0.4], [garage.door.at, garage.door.height + 0.15, front - 0.1], colors.steel),
    ...forecourt(),
    ...shopShelves(),
    ...garageFurniture(),
  ]
  root.add(merge(shell, plain()))

  const glass = new MeshLambertMaterial({ color: 0x9fc4c8, transparent: true, opacity: 0.16, depthWrite: false, side: DoubleSide })
  for (const [a, b] of windows) root.add(placed(new Mesh(new PlaneGeometry(b - a, door.height - 0.7), glass), [(a + b) / 2, (door.height + 0.7) / 2, front]))
  const createPane = (side: number): Object3D => {
    const pane = new Group()
    const half = door.width / 2
    pane.add(new Mesh(new PlaneGeometry(half, door.height), glass), merge([
      box([half, 0.07, 0.05], [0, door.height / 2 - 0.035, 0], colors.dark),
      box([half, 0.12, 0.05], [0, 0.06 - door.height / 2, 0], colors.dark),
      ...[-1, 1].map((end) => box([0.05, door.height, 0.05], [(end * (half - 0.05)) / 2, 0, 0], colors.dark)),
      box([half * 0.7, 0.1, 0.02], [0, 0.05, 0.01], colors.band),
    ], plain()))
    root.add(placed(pane, [door.at + (side * half) / 2, door.height / 2, front - 0.08]))
    return pane
  }
  const panes: Building['panes'] = [createPane(-1), createPane(1)]

  // Its top stays in place: it is scaled from there.
  const shutter = new Group()
  const slats = Array.from({ length: 20 }, (_, i) => box([garage.door.width, garage.door.height / 20 - 0.022, 0.05], [0, -((i + 0.5) * garage.door.height) / 20, 0.012], 0x9da3a6))
  shutter.add(merge([box([garage.door.width, garage.door.height, 0.03], [0, -garage.door.height / 2, 0], 0x70767a), ...slats], plain()))
  root.add(placed(shutter, [garage.door.at, garage.door.height, front - 0.03]))

  // Boards and lamps.
  const signs: [Object3D, Size][] = [
    [board(3.4, 0.62, 150, drawBand('整備工場  GARAGE')), [garage.door.at, height - 0.32, front + 0.49]],
    [board(3.2, 0.62, 150, drawBand('売店  WELCOME')), [door.at, height - 0.32, front + 0.49]],
  ]
  for (const [sign, at] of signs) root.add(placed(sign, at))
  const lamp = new MeshBasicMaterial({ color: 0xf6f3e4 })
  const shopLamps = [-6.6, -3.9, -1.2].map((x) => new BoxGeometry(1.7, 0.05, 0.3).translate(x, height - 0.75, -8.6))
  const canopyLamps = [-0.27, 0.27].flatMap((share) => [2.4, 5.6].map((z) => new BoxGeometry(2.7, 0.05, 0.35).translate((canopy.left + canopy.right) / 2 + share * (canopy.right - canopy.left), canopy.height - 0.03, z)))
  root.add(new Mesh(mergeGeometries([...shopLamps, ...canopyLamps])!, lamp))
  const tubes = new MeshBasicMaterial({ color: 0x24272a })
  root.add(new Mesh(mergeGeometries([-8.6, -12.6].flatMap((z) => [3.6, 7.2].map((x) => new BoxGeometry(2, 0.06, 0.16).translate(x, height - 0.3, z))))!, tubes))

  const prices = placed(new Group(), [-9.2, 0, 7.2], 0.5)
  prices.add(merge([rod(0.07, 5, [-0.6, 2.5, 0], colors.steel), rod(0.07, 5, [0.6, 2.5, 0], colors.steel), box([1.7, 2.5, 0.16], [0, 3.9, 0], colors.dark)], plain()))
  const price = board(1.6, 2.4, 160, drawSign)
  prices.add(placed(price, [0, 3.9, 0.09]))
  root.add(prices)

  const rooms = createRooms()
  root.add(...Object.values(rooms))
  return { root, shutter, panes, rooms, tubes }
}

/** Canopy, island, pumps and kerbs. */
function forecourt(): BufferGeometry[] {
  const { left, right, front, back, height } = canopy
  const [x, z] = [(left + right) / 2, (front + back) / 2]
  const island = left + 0.9
  const pump = (at: number) => [
    box([0.55, 1.45, 0.8], [island, 0.88, at], colors.pump),
    box([0.57, 0.4, 0.62], [island, 1.36, at], colors.dark),
    box([0.6, 0.16, 0.86], [island, 1.68, at], colors.roof),
    box([0.1, 0.34, 0.12], [island + 0.33, 1.02, at + 0.24], colors.dark),
  ]
  return [
    box([right - left, 0.42, front - back], [x, height + 0.21, z], colors.roof),
    box([right - left + 0.08, 0.2, front - back + 0.08], [x, height + 0.12, z], colors.band),
    box([1.1, 0.16, 5.6], [island, 0.08, z], 0xa9a7a0),
    ...[back + 1, front - 1].map((at) => box([0.28, height, 0.28], [island, height / 2, at], colors.steel)),
    ...[back + 0.5, front - 0.8].map((at) => box([0.28, height, 0.28], [right - 0.4, height / 2, at], colors.steel)),
    ...pump(z - 0.95), ...pump(z + 0.95),
    // Tyres to sell, a bin and a drinks machine beside the shop door.
    box([1, 1.85, 0.75], [-0.25, 0.95, building.front + 0.6], colors.red),
    box([0.86, 0.8, 0.03], [-0.25, 1.35, building.front + 0.98], 0xe9eef0),
    ...Array.from({ length: 8 }, (_, i) => rod(0.045, 0.16, [-0.58 + 0.22 * (i % 4), i < 4 ? 1.52 : 1.2, building.front + 1], [0x2f7d4f, 0xe0b01c, 0x2558a8, 0xd9581a][i % 4]!)),
    rod(0.24, 0.85, [-6.2, 0.43, building.front + 0.55], colors.steel),
  ]
}

/** A closed counter and full shelves: nothing to do there yet. */
function shopShelves(): BufferGeometry[] {
  const goods = [0xb3261e, 0xe0b01c, 0x2558a8, 0x2f7d4f, 0xf6f4ec, 0xd9581a]
  const rack = (x: number, z: number) => [0.35, 0.85, 1.35].flatMap((y, level) => [
    box([2.2, 0.04, 0.45], [x, y, z], colors.steel),
    ...Array.from({ length: 9 }, (_, i) => box([0.17, 0.26 + 0.06 * ((i * 7 + level) % 3), 0.3], [x - 0.96 + 0.24 * i, y + 0.18, z], goods[(i * 5 + level * 2 + Math.abs(Math.round(x))) % goods.length]!)),
  ])
  return [
    ...rack(-7.2, -9.4), ...rack(-7.2, -11.5), ...rack(-4, -11.5), ...rack(-4.4, -9.6),
    box([2.4, 1, 0.7], [-0.4, 0.5, -10], colors.wood),
    box([2.5, 0.05, 0.8], [-0.4, 1.02, -10], colors.cream),
    box([0.42, 0.3, 0.34], [-0.7, 1.2, -10], colors.dark),
  ]
}

/** The bench on the right, shelves on the walls. */
function garageFurniture(): BufferGeometry[] {
  const right = garage.right - 0.1
  return [
    box([0.8, 0.07, 5.2], [right - 0.42, 0.95, -11.3], colors.wood),
    ...[-13.7, -11.3, -8.9].map((z) => box([0.7, 0.92, 0.1], [right - 0.42, 0.46, z], colors.steel)),
    box([0.7, 0.55, 1.1], [right - 0.4, 0.3, -12.5], colors.red),
    // Tools on the wall, above the bench.
    box([0.04, 1.1, 2.6], [right - 0.03, 2.35, -11.9], 0x54585e),
    ...Array.from({ length: 9 }, (_, i) => box([0.03, 0.3 + 0.14 * (i % 3), 0.05], [right - 0.07, 2.4, -13 + 0.27 * i], i % 4 ? 0xb9bdc2 : colors.red)),
    // Yellow lines on the floor.
    ...[2.35, 5.9].map((x) => box([0.09, 0.012, 7], [x, 0.026, -11.2], 0xd8a81c)),
  ]
}

/** One thing for each kind of setting. */
function createRooms(): Building['rooms'] {
  const wall = garage.back + building.wall / 2
  const bench = garage.right - 0.55
  const cans = [0x0f8f86, 0xa81420, 0xe0b01c, 0x1b469c, 0xd9581a, 0xe9eae6]
  const paint = merge([
    box([1.5, 0.05, 0.3], [0, 0, 0], colors.wood),
    box([1.5, 0.05, 0.3], [0, 0.5, 0], colors.wood),
    ...cans.flatMap((color, i) => [0, 0.5].flatMap((y) => [rod(0.08, 0.26, [-0.62 + 0.25 * i, y + 0.155, 0.02], y ? cans[cans.length - 1 - i]! : color), rod(0.035, 0.05, [-0.62 + 0.25 * i, y + 0.31, 0.02], colors.cream)])),
  ], plain())
  const tyre = (y: number) => painted(new TorusGeometry(0.25, 0.1, 10, 24).rotateX(Math.PI / 2).translate(0, y, 0), 0x1b1d20)
  const rim = (y: number) => rod(0.17, 0.1, [0, y, 0], 0xb9bdc2)
  const tune = merge([0.12, 0.32, 0.52, 0.72].flatMap((y) => [tyre(y), rim(y)]), plain())
  const sound = merge([
    box([0.62, 0.32, 0.2], [0, 0.16, 0], colors.red),
    ...[-0.18, 0.18].map((x) => rod(0.1, 0.03, [x, 0.15, 0.1], colors.dark, true)),
    box([0.14, 0.07, 0.02], [0, 0.23, 0.105], 0xffd894),
    box([0.5, 0.025, 0.025], [0, 0.4, 0], colors.steel), ...[-0.24, 0.24].map((x) => box([0.025, 0.1, 0.025], [x, 0.36, 0], colors.steel)),
  ], plain())
  const image = new Group()
  image.add(merge([box([0.86, 0.56, 0.07], [0, 0.42, -0.04], colors.dark), box([0.1, 0.16, 0.08], [0, 0.08, -0.05], colors.dark), box([0.36, 0.03, 0.24], [0, 0.015, -0.03], colors.dark)], plain()), placed(board(0.8, 0.5, 400, drawScreen), [0, 0.42, 0.001]))
  const world = board(0.95, 1.25, 260, drawCalendar)
  const controls = board(1.7, 1.15, 260, drawPoster)
  return {
    paint: placed(paint, [8, 1.65, wall + 0.16]),
    tune: placed(tune, [7.35, 0.02, -8.9]),
    world: placed(world, [2.75, 2.35, wall + 0.02]),
    controls: placed(controls, [5.6, 2.4, wall + 0.02]),
    image: placed(image, [bench, 0.99, -12.7], -1.05),
    sound: placed(sound, [bench, 0.99, -10.4], -1.05),
  }
}

const drawBand = (text: string): Draw => (ctx, width, height) => {
  ctx.fillStyle = '#1f7a78'
  ctx.fillRect(0, 0, width, height)
  write(ctx, text, width / 2, height / 2 + 3, height * 0.5, '#f6f4ec')
}

const drawCalendar: Draw = (ctx, width, height) => {
  ctx.fillStyle = '#f6f4ec'
  ctx.fillRect(0, 0, width, height)
  // A mountain in the seasons, then the days.
  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.45)
  sky.addColorStop(0, '#5b8fc4')
  sky.addColorStop(1, '#e6c6a0')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, height * 0.45)
  for (const [color, foot, peak] of [['#4a6a7c', 0.45, 0.13], ['#b4552a', 0.45, 0.27]] as const) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, height * foot)
    ctx.quadraticCurveTo(width * (peak + 0.2), height * peak, width * 0.6, height * (peak + 0.12))
    ctx.lineTo(width, height * foot)
    ctx.fill()
  }
  for (let i = 0; i < 31; i++) write(ctx, `${i + 1}`, width * (0.11 + 0.13 * (i % 7)), height * (0.56 + 0.09 * Math.floor(i / 7)), 17, i % 7 ? '#202326' : '#b3261e')
}

const drawPoster: Draw = (ctx, width, height) => {
  ctx.fillStyle = '#22303f'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = ctx.fillStyle = '#f6f4ec'
  ctx.lineWidth = 6
  ctx.strokeRect(12, 12, width - 24, height - 24)
  // A gamepad, then the four arrows.
  const [x, y] = [width * 0.33, height * 0.5]
  ctx.beginPath()
  ctx.roundRect(x - 88, y - 42, 176, 76, 36)
  ctx.moveTo(x - 80, y + 12)
  ctx.quadraticCurveTo(x - 96, y + 84, x - 44, y + 34)
  ctx.moveTo(x + 80, y + 12)
  ctx.quadraticCurveTo(x + 96, y + 84, x + 44, y + 34)
  ctx.stroke()
  for (const [dx, dy, size] of [[-46, -8, 14], [20, 14, 12], [44, -20, 6], [58, -6, 6], [30, -6, 6]] as const) {
    ctx.beginPath()
    ctx.arc(x + dx, y + dy, size, 0, 2 * Math.PI)
    ctx.fill()
  }
  for (const [dx, dy, arrow] of [[0, -26, '↑'], [-52, 26, '←'], [0, 26, '↓'], [52, 26, '→']] as const) {
    ctx.strokeRect(width * 0.75 + dx - 22, y + dy - 22, 44, 44)
    write(ctx, arrow, width * 0.75 + dx, y + dy, 28, '#f6f4ec')
  }
}

const drawScreen: Draw = (ctx, width, height) => {
  const sky = ctx.createLinearGradient(0, 0, 0, height)
  sky.addColorStop(0, '#34548a')
  sky.addColorStop(1, '#dd8a58')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#1b2a33'
  ctx.beginPath()
  ctx.moveTo(0, height * 0.62)
  ctx.lineTo(width * 0.35, height * 0.3)
  ctx.lineTo(width * 0.62, height * 0.6)
  ctx.lineTo(width * 0.8, height * 0.45)
  ctx.lineTo(width, height * 0.66)
  ctx.lineTo(width, height)
  ctx.lineTo(0, height)
  ctx.fill()
  ctx.fillStyle = '#5a5f66'
  ctx.beginPath()
  ctx.moveTo(width * 0.49, height * 0.62)
  ctx.lineTo(width * 0.51, height * 0.62)
  ctx.lineTo(width * 0.8, height)
  ctx.lineTo(width * 0.2, height)
  ctx.fill()
}
