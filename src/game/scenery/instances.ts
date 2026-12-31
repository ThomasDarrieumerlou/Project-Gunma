import { InstancedMesh, type BufferGeometry, type Material, type Matrix4 } from 'three'
import type { PolePart } from '../poles/Poles'

/** Metres: what stands in the same square of the map is drawn, or skipped, together. */
export const SQUARE = 300

/** Sorts things by square of the map. */
export function bySquare<T>(things: T[], spotOf: (thing: T) => readonly [x: number, z: number]): T[][] {
  const squares = new Map<string, T[]>()
  for (const thing of things) {
    const key = spotOf(thing).map((value) => Math.floor(value / SQUARE)).join()
    const square = squares.get(key)
    if (square) square.push(thing)
    else squares.set(key, [thing])
  }
  return [...squares.values()]
}

/**
 * The same shape at many places. One mesh per square of the map rather than one for all: the graphics card only gets those in sight.
 * `parts` tells where each place went, in the same order. `reach`: metres from which it is too small to be seen.
 */
export function scatter(geometry: BufferGeometry, material: Material, places: Matrix4[], reach = Infinity): { meshes: InstancedMesh[]; parts: PolePart[] } {
  const parts: PolePart[] = new Array(places.length)
  const meshes = bySquare([...places.keys()], (i) => [places[i]!.elements[12]!, places[i]!.elements[14]!]).map((square) => {
    const mesh = new InstancedMesh(geometry, material, square.length)
    square.forEach((i, index) => {
      mesh.setMatrixAt(index, places[i]!)
      parts[i] = { mesh, index }
    })
    mesh.userData.reach = reach
    mesh.computeBoundingSphere() // where they stand: one that is hit later must not change it
    return mesh
  })
  return { meshes, parts }
}
