/** What is loaded around the camera, and how finely it is drawn. All distances are in metres. */
export interface ViewSettings {
  /** Nothing further is loaded nor drawn. */
  distance: number
  /** What was loaded stays until this much further: driving back and forth loads nothing twice. */
  margin: number
  /** Metres to move before looking again at what to load. */
  stride: number
  /** Chunks of terrain built per frame, so that none lasts longer than the others. */
  chunksPerFrame: number
  /**
   * From each distance on, the ground without a road is drawn with one point out of `step`. Closest first.
   * A step is a power of 2, up to 8.
   */
  details: { from: number; step: number }[]
  /** Metres per pixel of the map screen from which the satellite view only shows the ground and the lakes. */
  bareFrom: number
  /** The picture gets less sharp when the graphics card is late, and sharp again when it can. */
  resolution: {
    /** Frames per second to keep. A little less than the screen shows: one late frame is no reason to blur the picture. */
    target: number
    /** Shares of the full resolution, from the best to the lowest accepted. [1] turns this off. */
    levels: number[]
    /** Pixels per CSS pixel, at most, on a high-density screen. */
    maxRatio: number
  }
}

export const viewSettings: ViewSettings = {
  distance: 900,
  margin: 150,
  stride: 20,
  chunksPerFrame: 2,
  details: [{ from: 300, step: 2 }, { from: 550, step: 4 }],
  bareFrom: 2.5,
  resolution: { target: 57, levels: [1, 0.92, 0.85, 0.78, 0.7], maxRatio: 2 },
}
