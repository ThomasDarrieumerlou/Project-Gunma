import { Group, type Material, type Object3D } from 'three'

/** A piece of the scenery, built only when the camera comes near. */
export interface Plot {
  /** Where it stands, in metres: it goes with the rest of that square of the map. */
  x: number
  z: number
  /** One object at a time: the game stops between two of them when a picture is due. */
  build: () => Iterable<Object3D>
}

/** Some scenery of the whole map, ready to be built piece by piece. */
export interface Plan {
  plots: Plot[]
  /** What it is made of: the graphics card prepares it while the game loads, before any piece is built. */
  materials?: Material[]
  /** The same, for the shapes that are drawn many times. */
  instanced?: Material[]
}

/** Metres. The trees are planted by squares of 16 m, and must not be cut. */
export const PLOT = 320

export const squareOf = (x: number, z: number): [col: number, row: number] => [Math.floor(x / PLOT), Math.floor(z / PLOT)]

/** Everything at once. */
export const buildAll = ({ plots }: Plan): Group => {
  const group = new Group()
  for (const { build } of plots) for (const object of build()) group.add(object)
  return group
}
