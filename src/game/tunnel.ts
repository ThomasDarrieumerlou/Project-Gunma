/** Shape of a tunnel: straight walls, then half an ellipse. Shared by the map builder and the game. */
export interface TunnelArch {
  /** Metres from the centre line to the walls. */
  halfWidth: number
  wallHeight: number
  /** Height at the centre. */
  crown: number
}

/** Raised walkway between the road and each wall. */
export const WALKWAY = 0.75
const WALL_HEIGHT = 2.2

/** Smallest arch that leaves `clearance` metres above the whole road, and 0.7 m less at its very edges. */
export function tunnelArch(roadHalfWidth: number, clearance: number): TunnelArch {
  const halfWidth = roadHalfWidth + WALKWAY
  const wallHeight = Math.min(WALL_HEIGHT, clearance - 0.8)
  const needed = (offset: number, height: number) =>
    (height - wallHeight) / Math.sqrt(1 - (offset / halfWidth) ** 2)
  const rise = Math.max(needed(roadHalfWidth - 0.5, clearance), needed(roadHalfWidth, clearance - 0.7))
  return { halfWidth, wallHeight, crown: wallHeight + rise }
}
