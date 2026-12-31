import { CircleGeometry, CylinderGeometry, Group, Matrix4, MeshLambertMaterial, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { PolePart } from '../poles/Poles'
import type { Track } from '../track'
import { scatter } from './instances'
import { painted } from './painted'
import { createReflector, LEFT_REFLECTOR, RIGHT_REFLECTOR } from './reflectors'

const HEIGHT = 0.95
const BURIED = 0.3
const REACH = 400 // metres
const DISC = { radius: 0.08, height: 0.84, out: 0.05 }

/** On the ground beside the road. Its front (z) faces those for whom it stands on the left. */
export const placeDelineators = (tracks: Track[]): Matrix4[] =>
  tracks.flatMap((track) =>
    track.delineators.map(({ at, side }) => {
      const [dirX, dirZ] = track.directionAt(at)
      const up = new Vector3(0, 1, 0)
      const front = new Vector3(dirX * side, 0, dirZ * side)
      return new Matrix4().makeBasis(up.clone().cross(front), up, front).setPosition(...track.standAt(at, side))
    }),
  )

/** White posts with a reflector on each face, and what each one is made of. */
export function createDelineators(tracks: Track[]): { root: Group; parts: PolePart[][] } {
  const root = new Group()
  const places = placeDelineators(tracks)
  const parts: PolePart[][] = places.map(() => [])
  const post = new CylinderGeometry(0.035, 0.035, HEIGHT + BURIED, 6).translate(0, (HEIGHT - BURIED) / 2, 0)
  const disc = (color: number) => painted(new CircleGeometry(DISC.radius, 10).translate(0, DISC.height, DISC.out), color)
  const discs = mergeGeometries([disc(LEFT_REFLECTOR), disc(RIGHT_REFLECTOR).rotateY(Math.PI)])
  const white = new MeshLambertMaterial({ color: 0xd6d8d4, dithering: true })
  for (const [geometry, material] of [[post, white], [discs, createReflector()]] as const) {
    const { meshes, parts: placed } = scatter(geometry, material, places, REACH)
    placed.forEach((part, i) => parts[i]!.push(part))
    root.add(...meshes)
  }
  return { root, parts }
}
