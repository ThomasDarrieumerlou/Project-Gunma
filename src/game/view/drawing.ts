/** How the picture is drawn. Read once, when a game starts. */
export type DrawingId = 'natural' | 'manga'

export interface Drawing {
  name: string
  /** Dark lines around shapes, 0 to 1. 0 for none. */
  ink: number
  /** How flat the tones are by day: 0 for smooth ones, 1 for clear steps. */
  flat: number
  /** How much deeper colours and shadows get, 0 for none. */
  depth: number
}

export const drawings: Record<DrawingId, Drawing> = {
  natural: { name: 'Naturel', ink: 0, flat: 0, depth: 0 },
  manga: { name: 'Manga, traits encrés', ink: 0.8, flat: 0.5, depth: 0.25 },
}
