import { ShaderChunk } from 'three'

/**
 * Three.js computes every lamp on every pixel, even far beyond its reach: with the street lamps, a sixth of the time of a picture at night.
 * It already knows when a lamp does not reach a pixel, but only uses it for shadows. Same picture, less work.
 */
const START = '\t\tRE_Direct( directLight,'
export const LIT_BY = ['getPointLightInfo(', 'getSpotLightInfo(']

for (const info of LIT_BY) {
  const at = ShaderChunk.lights_fragment_begin.indexOf(START, ShaderChunk.lights_fragment_begin.indexOf(info))
  if (at < 0) console.warn(`Three.js changed: ${info}...) lights are no longer skipped`)
  else ShaderChunk.lights_fragment_begin = `${ShaderChunk.lights_fragment_begin.slice(0, at)}\t\tif ( directLight.visible ) RE_Direct( directLight,${ShaderChunk.lights_fragment_begin.slice(at + START.length)}`
}
