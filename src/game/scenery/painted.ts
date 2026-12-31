import { BufferAttribute, Color, type BufferGeometry } from 'three'

/** Gives one colour to all the corners of a shape. */
export function painted(geometry: BufferGeometry, color: number): BufferGeometry {
  const { r, g, b } = new Color(color)
  const { count } = geometry.getAttribute('position')
  return geometry.setAttribute('color', new BufferAttribute(Float32Array.from({ length: 3 * count }, (_, i) => [r, g, b][i % 3]!), 3))
}
