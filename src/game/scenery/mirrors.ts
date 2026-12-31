import { CircleGeometry, CylinderGeometry, Group, Matrix4, MeshLambertMaterial, TorusGeometry, Vector3, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PolePart } from '../poles/Poles'
import { POINT_SPACING, type Track } from '../track'
import { scatter } from './instances'
import { painted } from './painted'
import { curvatureAt } from './wear'

/** Round orange mirrors that show what comes behind a bend. Deduced: the map knows none here. Metres. */
export const mirrorSettings = {
  /** Radius of a bend that hides the road, its shortest length, and between two mirrors along a road. */
  bend: 28,
  shortest: 14,
  apart: 90,
  /** Centimetres of ground, 2.5 m from the inside of the bend, that hide the road. A wood does too. */
  hides: 90,
  /** Of the glass, and the height of its middle. */
  radius: 0.4,
  height: 2.5,
  /** Radians it looks down. */
  tilt: 0.12,
}

const REACH = 350
const BURIED = 1
const FREE = 2 // metres from any other pole
const ORANGE = 0xe0601c
const OUT = 0.1 // metres from the pole to the glass

/** Middle of the glass, seen from the foot of the pole. */
export const GLASS = new Vector3(0, mirrorSettings.height, OUT)

/** Where they stand: outside the blind bends, looking (z) at the inside, and in front of the side streets of a town. */
export function placeMirrors(tracks: Track[]): Matrix4[] {
  const { bend, shortest, apart, hides } = mirrorSettings
  const places: Matrix4[] = []
  for (const track of tracks) {
    const { points } = track
    const taken: number[] = []
    const add = (wanted: number, side: -1 | 1) => {
      const isBusy = (i: number) =>
        [...track.signs, ...track.lamps, ...track.delineators].some((pole) => pole.side === side && Math.abs(pole.at - i) * POINT_SPACING < FREE)
      const at = [0, 3, -3, 5, -5].map((shift) => wanted + shift).find((i) => i > 2 && i < points.length - 3 && !isBusy(i))
      if (at === undefined || taken.some((other) => Math.abs(other - at) * POINT_SPACING < apart)) return
      if (track.isUnder(at) || track.isInTunnel(at) || track.isMouth(at, side) || track.bedAt(at, side) !== null) return
      taken.push(at)
      const [dirX, dirZ] = track.directionAt(at)
      const up = new Vector3(0, 1, 0)
      const front = new Vector3(dirZ * side, 0, -dirX * side)
      places.push(new Matrix4().makeBasis(up.clone().cross(front), up, front).setPosition(...track.standAt(at, side)))
    }
    for (let from = 0; from < points.length; from++) {
      if (curvatureAt(points, from) < 1 / bend) continue
      let to = from
      while (to + 1 < points.length && curvatureAt(points, to + 1) >= 1 / bend) to++
      const middle = Math.round((from + to) / 2)
      const [ax, az] = track.directionAt(Math.max(0, middle - 3))
      const [bx, bz] = track.directionAt(Math.min(points.length - 1, middle + 3))
      const inside = ax * bz - az * bx > 0 ? 1 : -1
      const ground = (inside < 0 ? track.verges.left : track.verges.right)[middle]![2] ?? 0
      const isBlind = ground > hides || track.roadsideAt(middle, inside).soil === 'leaves'
      if ((to - from) * POINT_SPACING >= shortest && isBlind) add(middle, -inside as -1 | 1)
      from = to
    }
    for (const { at, road, index } of track.links) {
      const other = tracks[road]
      if (!other || !(track.roadsideAt(at, -1).isTown || track.roadsideAt(at, 1).isTown)) continue
      const last = other.points.length - 1
      if (index > 15 && index < last - 15) continue // it goes on: nobody comes out of it
      const [ox, , oz] = other.points[index > 15 ? Math.max(0, last - 20) : Math.min(last, 20)]!
      const [x, , z] = points[at]!
      const [dirX, dirZ] = track.directionAt(at)
      add(at, (ox - x) * -dirZ + (oz - z) * dirX > 0 ? -1 : 1)
    }
  }
  return places
}

/** The mirrors, and what each one is made of. From afar, their glass is only light above and dark below: see `view/Mirrors.ts`. */
export function createMirrors(tracks: Track[]): { root: Group; parts: PolePart[][] } {
  const { radius, height, tilt } = mirrorSettings
  const root = new Group()
  const places = placeMirrors(tracks)
  const parts: PolePart[][] = places.map(() => [])
  if (!places.length) return { root, parts }
  const hang = (shape: BufferGeometry) => shape.rotateX(tilt).translate(...GLASS.toArray())
  const glass = painted(new CircleGeometry(radius, 24), 0x8fa3ae)
  const [position, color] = [glass.getAttribute('position'), glass.getAttribute('color')]
  for (let i = 0; i < position.count; i++) if (position.getY(i) < -0.02) color.setXYZ(i, 0.07, 0.09, 0.07)
  const shape = mergeGeometries([
    painted(new CylinderGeometry(0.04, 0.04, height + 0.2 + BURIED, 8).translate(0, (height + 0.2 - BURIED) / 2, 0), ORANGE),
    painted(hang(new TorusGeometry(radius + 0.02, 0.035, 6, 24)), ORANGE),
    painted(hang(new CircleGeometry(radius + 0.03, 24).rotateY(Math.PI).translate(0, 0, -0.03)), ORANGE),
    hang(glass),
  ])
  const { meshes, parts: placed } = scatter(shape, new MeshLambertMaterial({ vertexColors: true, dithering: true }), places, REACH)
  placed.forEach((part, i) => parts[i]!.push(part))
  root.add(...meshes)
  return { root, parts }
}
