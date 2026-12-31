/**
 * Height inside a grid square cut in two triangles, as the terrain mesh draws it.
 * Corners: a (0, 0), b (1, 0), c (0, 1), d (1, 1).
 */
export function triangleHeight(a: number, b: number, c: number, d: number, u: number, v: number): number {
  if (u + v <= 1) return a + (b - a) * u + (c - a) * v
  return d + (c - d) * (1 - u) + (b - d) * (1 - v)
}
