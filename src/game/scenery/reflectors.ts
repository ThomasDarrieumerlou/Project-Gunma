import { MeshLambertMaterial } from 'three'
import { shineAtNight } from '../lighting/Lighting'

/** Colours of the two faces: the one a driver sees on the left of the road, and on the right. */
export const LEFT_REFLECTOR = 0xf4f6ff
export const RIGHT_REFLECTOR = 0xff6a10

/** How strong they shine back, how far, and the cone of the headlights: tangent where it starts to fade, and where it ends. */
const SHINE = { power: 5, reach: 130, cone: [0.3, 0.5] }
/** Metres of half width per metre of distance: as the eye sees a bright spot, it never gets smaller than a few pixels. */
const SMALLEST = 0.0022

/**
 * Sends the light of the headlights back to the driver, in the colours of its corners. Nothing is lit for real.
 * `uv` goes from 0 to 1 across each reflector, as the driver sees it.
 */
export function createReflector(): MeshLambertMaterial {
  const material = shineAtNight(new MeshLambertMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: SHINE.power }))
  // The camera is behind the car and looks the same way: near enough to where the light comes from.
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      // On the map, seen from the sky, nothing gets smaller with the distance: projectionMatrix[2][3] is 0.
      mvPosition.xy += (uv * 2.0 - 1.0) * max(0.0, mvPosition.z * projectionMatrix[2][3] * ${SMALLEST} - 0.07);
      gl_Position = projectionMatrix * mvPosition;`,
    )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `float away = length(vViewPosition);
      float aside = length(vViewPosition.xy) / max(0.01, vViewPosition.z);
      totalEmissiveRadiance *= vColor.rgb * (1.0 - smoothstep(${SHINE.cone[0]!.toFixed(2)}, ${SHINE.cone[1]!.toFixed(2)}, aside)) / (1.0 + pow(away / ${SHINE.reach.toFixed(1)}, 2.0));`,
    )
  }
  material.customProgramCacheKey = () => 'reflector'
  return material
}
