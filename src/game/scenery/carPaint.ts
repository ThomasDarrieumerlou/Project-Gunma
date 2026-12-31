import { Color, MeshStandardMaterial } from 'three'
import { finishes, stockSetup, type CarSetup } from '../vehicles/setup'
import type { VehicleSpec } from '../vehicles/spec'

const LOWER = 0.36 // height of the other colour of the doors, as a share of the car
const DIRT = 0x4a3c2a

/** Two colours, one above the other, that another hue can cover at an angle, then the dirt, thicker at the bottom. For corners given in the car. */
export class CarPaint {
  readonly material = new MeshStandardMaterial()
  private readonly look = { lower: { value: new Color() }, split: { value: 0 }, pearl: { value: 0 }, grime: { value: 0 }, dirt: { value: new Color(DIRT) } }

  constructor({ dimensions, look }: Pick<VehicleSpec, 'dimensions' | 'look'>) {
    this.look.split.value = LOWER * dimensions.height
    this.dress({ ...stockSetup, paint: look.paint })
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.look)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 onCar;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nonCar = position;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 onCar;\nuniform vec3 lower, dirt;\nuniform float split, pearl, grime;')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          diffuseColor.rgb = mix(lower, diffuseColor.rgb, step(split, onCar.y));
          float aslant = 1.0 - abs(dot(normal, normalize(vViewPosition)));
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.gbr * 0.8 + 0.12, pearl * smoothstep(0.15, 0.9, aslant));
          float patches = 0.5 + 0.25 * sin(onCar.x * 7.0 + 3.0 * sin(onCar.z * 3.1)) + 0.25 * sin(onCar.z * 9.0 + 2.0 * sin(onCar.y * 11.0));
          float dust = clamp(grime * mix(1.25, 0.35, smoothstep(0.2, 1.1, onCar.y)) * (0.65 + 0.7 * patches), 0.0, 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, dirt, dust);
          roughnessFactor = mix(roughnessFactor, 1.0, dust);
          metalnessFactor *= 1.0 - dust;`,
        )
    }
    this.material.customProgramCacheKey = () => 'car-paint'
  }

  /** Colours of the garage. */
  dress({ paint, finish, lower }: CarSetup): void {
    const { roughness, metalness, pearl } = finishes[finish]
    this.material.color.set(paint)
    Object.assign(this.material, { roughness, metalness })
    this.look.lower.value.set(lower ?? paint)
    this.look.pearl.value = pearl
  }

  /** 0 is clean, 1 is as dirty as it gets. */
  setGrime(grime: number): void {
    this.look.grime.value = grime
  }
}
