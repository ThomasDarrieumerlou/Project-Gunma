// Ground and asphalt that change from place to place. All drawn by the graphics card from one small noise picture.
import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  MeshLambertMaterial,
  RepeatWrapping,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { MARKING } from '../roadStandards'
import type { TerrainLayout } from '../track'
import type { Area } from '../view/View'
import type { Soil } from '../roadsides'
import { PLANTS, type Canopy, type Plant, type Vegetation } from '../vegetation'
import { asphaltSettings, concreteSettings, groundSettings, litterSettings, paintSettings, reliefSettings, rubberSettings, snowSettings, wetSettings } from './surfaceSettings'

/**
 * Vertex attribute, three numbers. First, REACH less the metres to the edge: a shape without the attribute is far from any.
 * Last, metres along the road. Between them, on asphalt: lanes from the left line; on the ground: 1 for gravel, -1 for leaves;
 * on a sidewalk: metres from the kerb to the yellow blocks, or 0.
 * On paint: wear on top of its age, metres to the right of the middle of the road, metres along it.
 */
export const ROAD_ATTRIBUTE = 'road'
export const REACH = 20
/**
 * Vertex attribute of the roads, four numbers from -1 to 1, a byte each: how much water stays there, see `poolAt`, how easily it freezes,
 * see `frostAt`, how far across the road, from 0 in the middle to 1 on its edges and beyond, and 1 less the dead leaves it gets, see `shedAt`:
 * a shape without the attribute reads 1 there.
 */
export const POOL_ATTRIBUTE = 'pool'
/**
 * Vertex attribute of the roads and of their paint, four numbers from -1 to 1, a byte each: wear, potholes, bumps, and 1 less the earth.
 * See `RoadLook`. A shape without it is an ordinary road.
 */
export const STATE_ATTRIBUTE = 'condition'
export const SOIL_CODE: Record<Soil, number> = { gravel: 1, grass: 0, leaves: -1 }

const NOISE_SIZE = 256
const COVER_CELL = 8 // metres
const LEVELS = 4 // numbers of a cell: every tree, those that lose their leaves, the forest seen from afar, the fields
/** What the forest and the fields write in the last two. Between two values, the graphics card blends. */
const FOREST: Partial<Record<Plant, number>> = { conifer: 128, broadleaf: 255 }
const MIXED = 190 // trees that the map does not name
const CROPS: Partial<Record<Plant, number>> = { field: 128, paddy: 255 }
const COVER_BY_TREE = [60, 40, 25] // out of 255: on its cell, beside it, at the corners

/** Repeating noise: large blots in red and green, fine grain in blue, pure chance in alpha. */
export function createNoise(size = NOISE_SIZE): DataTexture {
  let seed = 33
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const data = new Uint8Array(size * size * 4)
  const addBlots = (channel: number, first: number, octaves: number) => {
    const values = new Float32Array(size * size)
    for (let octave = 0; octave < octaves; octave++) {
      const cells = first << octave
      const grid = Float32Array.from({ length: cells * cells }, random)
      const step = size / cells
      for (let i = 0; i < values.length; i++) {
        const [u, v] = [(i % size) / step, Math.floor(i / size) / step]
        const [c, r] = [Math.floor(u), Math.floor(v)]
        const [s, t] = [MathUtils.smoothstep(u - c, 0, 1), MathUtils.smoothstep(v - r, 0, 1)]
        const at = (col: number, row: number) => grid[(row % cells) * cells + (col % cells)]!
        values[i]! += MathUtils.lerp(MathUtils.lerp(at(c, r), at(c + 1, r), s), MathUtils.lerp(at(c, r + 1), at(c + 1, r + 1), s), t) / 2 ** octave
      }
    }
    const [low, high] = values.reduce(([a, b], value) => [Math.min(a, value), Math.max(b, value)], [Infinity, -Infinity])
    values.forEach((value, i) => (data[4 * i + channel] = (255 * (value - low)) / (high - low)))
  }
  addBlots(0, 8, 4)
  addBlots(1, 8, 4)
  addBlots(2, 64, 2)
  for (let i = 3; i < data.length; i += 4) data[i] = random() * 255
  const texture = new DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  // No anisotropy: it cost an eighth of the picture on a small graphics card, and noise does not show it.
  texture.needsUpdate = true
  return texture
}

const CRACKS_SIZE = 512

/**
 * Repeating cracks of old asphalt, 0 to 1: it splits into slabs with corners. In red, small ones, 14 on a side; in green, large ones, 5 on a side.
 * A picture rather than a sum in the shader: seen from afar, it blurs by itself instead of flickering.
 */
export function createCracks(size = CRACKS_SIZE): DataTexture {
  let seed = 71
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const data = new Uint8Array(size * size * 4).fill(255)
  sharedNoise ??= createNoise()
  const blots = sharedNoise.image.data as Uint8Array
  const blotAt = (u: number, v: number) => 4 * ((Math.floor(v * NOISE_SIZE) % NOISE_SIZE) * NOISE_SIZE + (Math.floor(u * NOISE_SIZE) % NOISE_SIZE)) + 1
  const addSlabs = (channel: number, cells: number, width: number) => {
    // Flat numbers, without small objects: this runs for each dot while the game loads.
    const middles = Float32Array.from({ length: 3 * cells * cells }, (_, i) => (i % 3 === 2 ? random() : 0.1 + 0.8 * random()))
    for (let i = 0; i < size * size; i++) {
      const u = (i % size) / size
      const v = Math.floor(i / size) / size
      // Not quite straight.
      const x = cells * u + 0.32 * (blots[blotAt(2 * u, 2 * v)]! / 255 - 0.5)
      const y = cells * v + 0.32 * (blots[blotAt(2 * v + 0.37, 2 * u)]! / 255 - 0.5)
      const col = Math.floor(x)
      const row = Math.floor(y)
      let [nearest, second, own, other] = [9, 9, 0, 0]
      let [ownX, ownY, otherX, otherY] = [0, 0, 0, 0]
      for (let k = 0; k < 9; k++) {
        const c = col + (k % 3) - 1
        const r = row + Math.floor(k / 3) - 1
        const at = 3 * (((r + cells) % cells) * cells + ((c + cells) % cells))
        const far = (c + middles[at]! - x) ** 2 + (r + middles[at + 1]! - y) ** 2
        if (far < nearest) {
          second = nearest
          other = own
          otherX = ownX
          otherY = ownY
          nearest = far
          own = middles[at + 2]!
          ownX = c + middles[at]!
          ownY = r + middles[at + 1]!
        } else if (far < second) {
          second = far
          other = middles[at + 2]!
          otherX = c + middles[at]!
          otherY = r + middles[at + 1]!
        }
      }
      // To the limit between both slabs, in dots of the picture.
      const away = ((second - nearest) / (2 * Math.hypot(otherX - ownX, otherY - ownY))) * (size / cells)
      if (away >= width) data[4 * i + channel] = 0
      else data[4 * i + channel] = 255 * (0.25 + 0.75 * (((own + other) * 7.3) % 1)) * (1 - MathUtils.smoothstep(away, 0.4 * width, width)) // some are hardly open
    }
  }
  addSlabs(0, 14, 1.7)
  addSlabs(1, 5, 1.9)
  const texture = new DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4 // seen at a low angle, thin lines need it, and only old roads read it
  texture.needsUpdate = true
  return texture
}
let sharedCracks: DataTexture | undefined

/** What the weather leaves on every surface at once. The game sets it. */
export const groundWeather = {
  /** Where the air is mild, then where it freezes, 0 to 1: how wet it is, how far the puddles spread, how much snow covers, how far black ice spreads. */
  mildGround: { value: new Vector4() },
  coldGround: { value: new Vector4() },
  /** Metres above the sea: mild below the first, freezing above the second. */
  freezing: { value: new Vector2(1e6, 2e6) },
  /** How much rain falls in them, 0 to 1, and seconds. */
  rainfall: { value: new Vector2() },
  /** On the trees: where the wind goes, x and z, longer when it blows harder, then seconds. */
  sway: { value: new Vector3() },
  /** Of the season: what multiplies the colour of the grass, and the colour of the leaves. */
  bloom: { value: new Color(1, 1, 1) },
  leaves: { value: new Color(1, 1, 1) },
  /** Dead leaves: their colour, and how many lie on the ground, 0 to 1. */
  litterTint: { value: new Color(0, 0, 0) },
  fallen: { value: 0 },
  /** What grows in the fields and in the rice paddies. */
  fieldTint: { value: new Color(1, 1, 1) },
  paddyTint: { value: new Color(1, 1, 1) },
}

/** The weather on the ground at a height. The same sum as `Weather`. */
const GROUND_AT = /* glsl */ `
uniform vec4 mildGround, coldGround;
uniform vec2 freezing;
vec4 groundAt(float height) { return mix(mildGround, coldGround, smoothstep(freezing.x, freezing.y, height)); }
`

/** Water on a surface: how much darker it gets, and how much it shines, both from 0 to 1. */
const WATER = { ground: [0.35, 0], asphalt: [0.42, 1], paint: [0.25, 0.9], concrete: [0.38, 0.5] } as const
const SHINE = /* glsl */ `
float gloss = 0.0;
float puddle = 0.0;

// A film of water over the matt surface: it returns the lamps as long streaks, more so at a grazing angle.
void RE_Direct_Wet(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Lambert(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  if (gloss <= 0.0) return;
  vec3 middle = normalize(directLight.direction + geometryViewDir);
  float returned = 0.02 + 0.98 * pow(1.0 - saturate(dot(geometryViewDir, middle)), 5.0);
  float lit = saturate(dot(geometryNormal, directLight.direction));
  reflectedLight.directSpecular += directLight.color * (gloss * lit * returned * ${wetSettings.lamps.toFixed(2)} * pow(saturate(dot(geometryNormal, middle)), ${wetSettings.sharpness.toFixed(1)}));
}
#undef RE_Direct
#define RE_Direct RE_Direct_Wet
`

/** One picture for every surface: it takes a moment to compute. */
let sharedNoise: DataTexture | undefined

/** For what must blend with the ground. */
export const sharedNoiseTexture = (): DataTexture => (sharedNoise ??= createNoise())

/** The second channel of the shared noise, from 0 to 1, as the graphics card reads it up close. */
export function noiseAt(u: number, v: number): number {
  sharedNoise ??= createNoise()
  const data = sharedNoise.image.data as Uint8Array
  const [x, y] = [u * NOISE_SIZE - 0.5, v * NOISE_SIZE - 0.5]
  const [col, row] = [Math.floor(x), Math.floor(y)]
  const at = (c: number, r: number) => data[4 * (MathUtils.euclideanModulo(r, NOISE_SIZE) * NOISE_SIZE + MathUtils.euclideanModulo(c, NOISE_SIZE)) + 1]! / 255
  const [s, t] = [x - col, y - row]
  return MathUtils.lerp(MathUtils.lerp(at(col, row), at(col + 1, row), s), MathUtils.lerp(at(col, row + 1), at(col + 1, row + 1), s), t)
}

/** The four channels of the shared noise at one of its dots, from 0 to 1. */
export function texelAt(col: number, row: number): [number, number, number, number] {
  sharedNoise ??= createNoise()
  const data = sharedNoise.image.data as Uint8Array
  const first = 4 * (MathUtils.euclideanModulo(row, NOISE_SIZE) * NOISE_SIZE + MathUtils.euclideanModulo(col, NOISE_SIZE))
  return [data[first]! / 255, data[first + 1]! / 255, data[first + 2]! / 255, data[first + 3]! / 255]
}

/** The state of the road at a spot, for the asphalt and all that is painted on it. The potholes and bumps are where `reliefAt` has them. */
const RELIEF = () => {
  const { bump, cell, share, radius } = reliefSettings
  const [size, least, most] = [cell, ...radius].map((value) => value.toFixed(3))
  return /* glsl */ `
  float dirt = 1.0 - vState.w;
  float earthy = 0.0, holed = 0.0, filled = 0.0;
  float broken = 0.0, sunk = 0.0; // around a pothole, and under its rim
  if (vState.y > 0.01) {
    vec4 grit = texture2D(noise, spot.zx / 2.1);
    vec2 at = spot.xz / ${size};
    vec2 id = floor(at);
    vec4 luck = textureLod(noise, (id + 0.5) / ${NOISE_SIZE}.0, 0.0);
    if (luck.a < ${share.toFixed(3)} * vState.y) {
      vec4 more = textureLod(noise, (id + vec2(37.5, 91.5)) / ${NOISE_SIZE}.0, 0.0);
      vec2 off = (at - id - 0.5 - 0.4 * (vec2(more.a, luck.b) - 0.5)) * ${size} / mix(${least}, ${most}, more.b);
      off *= vec2(0.75 + 0.6 * more.r, 1.35 - 0.6 * more.r); // seldom round
      // Asphalt breaks in chunks: a ragged outline, large notches then small ones.
      float torn = length(off) + 1.5 * (fine.r - 0.5) + 1.1 * (fine.g - 0.5) + 0.8 * (grit.r - 0.5);
      if (luck.g > 0.4) {
        float soft = 0.05 + fwidth(torn);
        holed = 1.0 - smoothstep(0.8 - soft, 0.8 + soft, torn);
        sunk = holed * smoothstep(0.35, 0.8, torn);
        broken = (1.0 - smoothstep(0.85, 1.7, torn)) * (1.0 - holed);
      } else filled = 1.0 - smoothstep(0.95, 1.05, torn);
    }
  }
  relief += ${bump.toFixed(3)} * vState.z * (near.g - 0.5);
  if (dirt > 0.01) {
    // First on the sides and in patches, then everywhere.
    float bare = 0.45 * near.r + 0.35 * fine.g + 0.2 * broad.r - 0.35 * smoothstep(0.5, 0.95, vPool.z);
    earthy = smoothstep(-0.1, 0.1, 1.6 * dirt - 0.3 - bare);
  }
`
}

/** Light falls on the bumps. A pothole has its shadow painted: too steep, it would show the dots of the screen. After Mikkelsen, "Bump Mapping Unparametrized Surfaces on the GPU". */
const BEND = /* glsl */ `
  float isNear = 1.0 - smoothstep(25.0, 60.0, length(vViewPosition));
  vec2 rise = vec2(dFdx(relief), dFdy(relief)) * isNear * ${asphaltSettings.relief.toFixed(2)};
  if (rise.x != 0.0 || rise.y != 0.0) {
    vec3 sideways = dFdx(-vViewPosition), upwards = dFdy(-vViewPosition);
    vec3 first = cross(upwards, normal), second = cross(normal, sideways);
    float area = dot(sideways, first);
    normal = normalize(abs(area) * normal - sign(area) * (rise.x * first + rise.y * second));
  }
`

/** The same sum as `puddleAt`, then the rings of the drops, close to the camera. */
const PUDDLE = /* glsl */ `
  puddle = vPool.x > 0.0 ? smoothstep(0.0, 0.12, vPool.x + near.g + 0.6 * holed - mix(2.2, 1.1, puddles)) : 0.0; // a pothole keeps more
  if (puddle > 0.0) {
    tint *= 1.0 - 0.35 * puddle;
    gloss = mix(gloss, 1.0, puddle);
    float away = length(vViewPosition);
    if (rainfall.x > 0.0 && away < 30.0) {
      float rings = 0.0;
      for (int k = 0; k < 2; k++) {
        vec2 at = spot.xz * 3.5 + 0.37 * float(k);
        vec4 luck = textureLod(noise, (floor(at) + 0.5 + 91.0 * float(k)) / ${NOISE_SIZE}.0, 0.0);
        float age = fract(rainfall.y * 1.4 + luck.a);
        float ring = abs(length(fract(at) - 0.35 - 0.3 * luck.rb) - 0.45 * age);
        rings += (1.0 - smoothstep(0.0, 0.07, ring)) * (1.0 - age) * step(luck.b, rainfall.x);
      }
      gloss *= 1.0 + 0.9 * rings * (1.0 - away / 30.0);
    }
  }
`

/** The same sum as `iceAt`. Dark and smooth as a mirror, with a pale edge that gives it away. */
const ICE = /* glsl */ `
  if (ice > 0.0 && vPool.y > 0.0) {
    float frozen = vPool.y + textureLod(noise, spot.zx / 47.0, 0.0).g - mix(2.2, 1.1, ice);
    float iced = smoothstep(0.0, 0.12, frozen);
    tint = mix(tint, vec3(0.42, 0.5, 0.58), 0.35 * smoothstep(-0.05, 0.03, frozen) * (1.0 - smoothstep(0.05, 0.16, frozen)));
    tint *= 1.0 - 0.3 * iced;
    gloss = mix(gloss, 1.0, iced);
    puddle = max(puddle, iced);
  }
`

/**
 * Dead leaves on a road, thick on its edges and thin where the wheels pass. Up close, one by one; further, their average colour.
 * The same sum as `litterAt`, with small patches.
 */
const LEAVES = /* glsl */ `
  float shed = fallen * (1.0 - vPool.w) * smoothstep(0.6, 0.9, up); // none on a wall
  if (shed > 0.004) {
    float amount = shed * mix(${litterSettings.middle.toFixed(2)}, 1.0, smoothstep(${litterSettings.gather.map((value) => value.toFixed(2)).join(', ')}, vPool.z)) * (0.35 + 1.3 * near.g) * (1.0 - 0.7 * swept);
    vec2 at = spot.xz * 9.0 + 4.0 * near.rg;
    float blur = fwidth(at.x) + fwidth(at.y);
    at.x += 7.0 * fract(sin(floor(at.y) * 12.9898) * 43.7585); // no straight columns
    vec4 leaf = textureLod(noise, (floor(at) + 0.5) / ${NOISE_SIZE}.0, 0.0);
    vec2 inside = fract(at) - 0.5 - 0.45 * (leaf.rg - 0.5);
    inside = mat2(cos(leaf.b * 6.3), -sin(leaf.b * 6.3), sin(leaf.b * 6.3), cos(leaf.b * 6.3)) * inside;
    float single = step(leaf.a, 1.2 * amount) * (1.0 - smoothstep(0.3, 0.42, length(inside * vec2(1.0, 1.7))));
    float covered = mix(single, 0.45 * amount, smoothstep(0.25, 0.9, blur));
    covered = max(covered, 0.9 * smoothstep(0.4, 0.95, amount + 0.5 * (fine.r - 0.5)));
    tint = mix(tint, litterTint * (0.55 + 0.9 * mix(0.5, leaf.g, single)) * (1.0 - 0.35 * film), covered);
    gloss *= 1.0 - 0.7 * covered;
    puddle *= 1.0 - 0.5 * covered;
  }
`

/** How well each kind of surface holds the snow, 0 to 1: it slides off what is steep, and wheels push it to the sides. */
const HOLDS = {
  ground: 'smoothstep(0.35, 0.75, up)',
  asphalt: '0.86 + 0.14 * vPool.z',
  paint: '0.86 + 0.14 * vPool.z',
  concrete: '0.95 * smoothstep(0.35, 0.75, up)',
} as const
/** Brightness of the snow on a road: pressed in the middle, heaped on the sides, without a straight limit. */
const PACKED = `mix(${snowSettings.packed.toFixed(2)}, 1.0, smoothstep(0.55, 0.95, vPool.z + 0.3 * (near.g - 0.5)))`
const SNOW = /* glsl */ `
  if (snow > 0.0) {
    float patchy = 0.6 * near.r + 0.4 * fine.g;
    float white = open * smoothstep(patchy - 0.2, patchy + 0.2, 1.4 * snow * (HOLDS) - 0.2);
    tint = mix(tint, ${`vec3(${snowSettings.color.join(', ')})`} * (PACKED) * (0.86 + 0.14 * near.b + 0.1 * fine.b), white);
    gloss *= 1.0 - white;
    puddle *= 1.0 - white;
  }
`

/** A Lambert material whose colour comes from `body`, GLSL that sets `vec3 tint`. It reads `spot` (world), `up` and `road`. */
function createSurface(name: string, kind: keyof typeof WATER, uniforms: Record<string, unknown>, body: string, define = ''): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ dithering: true })
  const [soaks, shines] = WATER[kind]
  sharedNoise ??= createNoise()
  const values = Object.fromEntries(Object.entries({ noise: sharedNoise, ...uniforms }).map(([key, value]) => [key, { value }]))
  const typeOf = (value: unknown) => ((value as Texture).isTexture ? 'sampler2D' : (value as Color).isColor ? 'vec3' : Array.isArray(value) ? `vec${value.length}` : 'float')
  const declared = Object.entries(values).map(([key, { value }]) => `uniform ${typeOf(value)} ${key};`).join('\n')
  const isRoad = kind === 'asphalt'
  const hasState = isRoad || kind === 'paint'
  const varyings = `varying vec3 vSpot;\nvarying float vUp;\nvarying vec3 vRoad;\nvarying vec4 vPool;\n${hasState ? 'varying vec4 vState;\n' : ''}`
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, values, groundWeather)
    shader.vertexShader = `attribute vec3 ${ROAD_ATTRIBUTE};\nattribute vec4 ${POOL_ATTRIBUTE};\n${hasState ? `attribute vec4 ${STATE_ATTRIBUTE};\n` : ''}${varyings}${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vSpot = (modelMatrix * vec4(position, 1.0)).xyz;
      vUp = normalize(mat3(modelMatrix) * normal).y;
      vRoad = ${ROAD_ATTRIBUTE};
      vPool = ${POOL_ATTRIBUTE};${hasState ? `\n      vState = ${STATE_ATTRIBUTE};` : ''}`,
    )
    shader.fragmentShader = `${varyings}${declared}\n${GROUND_AT}uniform vec2 rainfall;\nuniform vec3 bloom, leaves, litterTint, fieldTint, paddyTint;\nuniform float fallen;\n${define}\n${shader.fragmentShader}`.replace('#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${SHINE}`).replace(
      '#include <opaque_fragment>',
      `// The sky, which has the colour of the fog near the ground.
      outgoingLight += reflectedLight.directSpecular;
      #ifdef USE_FOG
        outgoingLight += fogColor * gloss * mix(${wetSettings.sky.toFixed(2)}, ${wetSettings.puddle.toFixed(2)}, puddle) * pow(1.0 - saturate(dot(normal, geometryViewDir)), mix(4.0, 2.5, puddle));
      #endif
      #include <opaque_fragment>`,
    ).replace(
      '#include <color_fragment>',
      `vec3 spot = vSpot;
      float up = abs(vUp);
      float edge = ${REACH.toFixed(1)} - vRoad.x;
      vec4 broad = texture2D(noise, spot.xz / 190.0);
      vec4 near = texture2D(noise, spot.zx / 23.0);
      vec4 fine = texture2D(noise, spot.xz / 5.3);
      vec4 state = groundAt(spot.y);
      float wetness = state.x, puddles = state.y, snow = state.z, ice = state.w;
      vec3 tint;
      float swept = 0.0; // by the wheels
      float relief = 0.0; // metres
      ${hasState ? RELIEF() : ''}
      ${body}
      // Water stays longer in some places than in others.
      float open = 1.0 - saturate(-vPool.y); // 0 in a tunnel
      float film = open * smoothstep(0.0, 0.6, wetness - 0.5 * (1.0 - wetness) * near.g) * wetness;
      tint *= 1.0 - ${soaks.toFixed(2)} * film;
      gloss = ${shines.toFixed(2)} * film * (0.55 + 0.45 * smoothstep(0.3, 0.7, broad.g + 0.4 * (fine.r - 0.5))) * diffuseColor.a;
      ${hasState ? 'gloss *= 1.0 - 0.8 * earthy;' : ''}
      ${isRoad ? PUDDLE + ICE : ''}
      ${kind === 'ground' ? '' : LEAVES}
      ${SNOW.replace('HOLDS', HOLDS[kind]).replace('PACKED', kind === 'asphalt' || kind === 'paint' ? PACKED : '1.0')}
      diffuseColor.rgb = tint;`,
    )
    if (isRoad) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${BEND}`)
  }
  material.customProgramCacheKey = () => name
  material.addEventListener('dispose', () => {
    for (const { value } of Object.values(values)) if ((value as Texture).isTexture) (value as Texture).dispose()
  })
  return material
}

export function createAsphalt(settings = asphaltSettings): MeshLambertMaterial {
  const { color, creep, contrast, wheels, repair, crack, repairOdds, repairEvery, fresh, pale } = settings
  sharedCracks ??= createCracks()
  const uniforms = { cracks: sharedCracks, asphalt: new Color(color), earth: new Color(groundSettings.earth), gravel: new Color(groundSettings.gravel), grass: new Color(groundSettings.grass), fresh: new Color(fresh), pale: new Color(pale), creep, contrast, wheels, repair, crack, repairOdds, repairEvery }
  return createSurface('asphalt', 'asphalt', uniforms, /* glsl */ `
    float old = max(0.0, vState.x), young = max(0.0, -vState.x);
    float shade = 1.0 + contrast * (1.0 - 0.6 * young) * (broad.r + near.g + 0.6 * (fine.b - 0.5) - 1.0);
    float onLanes = vRoad.x > 0.0 ? smoothstep(0.7, 1.3, edge) : 0.0;
    float across = fract(vRoad.y);
    float wheel = 1.0 - smoothstep(0.05, 0.16, abs(abs(across - 0.5) - 0.25));
    shade -= wheels * wheel * onLanes * (0.5 + broad.g);
    swept = wheel * onLanes;

    // A repair fills a lane from one straight joint to the next.
    float piece = floor(vRoad.z / repairEvery);
    vec4 luck = textureLod(noise, (vec2(piece, floor(vRoad.y) * 37.0 + piece * 5.0) + 0.5) / ${NOISE_SIZE}.0, 0.0);
    float along = fract(vRoad.z / repairEvery);
    float inside = min(min(along - 0.08, 0.35 + 0.55 * fract(luck.a * 97.0) - along) * repairEvery, min(across - 0.06, 0.94 - across) * 3.0);
    float isRepaired = onLanes * step(luck.a, (1.0 - young) / repairOdds + 0.12 * old + 0.3 * vState.z);
    shade -= isRepaired * repair * (smoothstep(0.0, 0.04, inside) + 0.7 * (smoothstep(-0.05, 0.0, inside) - smoothstep(0.02, 0.08, inside)));

    float line = abs(near.r - 0.5);
    float cracked = (1.0 - smoothstep(0.0, 0.006 + 0.008 * old + fwidth(near.r), line)) * smoothstep(0.55, 0.7, broad.g + 0.5 * old - 0.6 * young) * (1.0 - isRepaired) * (1.0 - smoothstep(0.1, 0.5, old));
    shade -= crack * cracked * smoothstep(0.3, 0.0, fwidth(near.r) * 12.0);

    // An old road splits into slabs, small ones where the wheels pass and around the potholes.
    if (old > 0.02 || broken > 0.0) {
      float small = texture2D(cracks, spot.xz / 3.7).r;
      float large = texture2D(cracks, vec2(0.8 * spot.x - 0.6 * spot.z, 0.6 * spot.x + 0.8 * spot.z) / 9.1).g;
      float tired = old * (1.0 - 0.9 * isRepaired);
      float webbed = tired * smoothstep(0.62, 0.82, 0.4 * near.b + 0.3 * near.r + 0.3 * broad.r + 0.22 * old + 0.1 * swept);
      float split = tired * smoothstep(0.4, 0.55, 0.6 * near.g + 0.4 * broad.b + 0.12 * old);
      shade -= crack * (1.9 * small * max(webbed, broken) + 1.6 * large * split);
      // Stones that came off.
      shade += old * 0.16 * (fine.b - 0.5) * smoothstep(0.4, 0.7, near.g);
      // Around a pothole it is about to come off too.
      shade += 0.5 * broken * (fine.b - 0.5);
    }

    tint = mix(mix(asphalt, pale, 0.6 * old * (1.0 - 0.8 * isRepaired)), fresh, 0.75 * young) * shade;
    tint *= 1.0 - 0.25 * filled;
    // Below the asphalt, its bed of grey stones, with some dust at the bottom, in the shadow of the rim.
    if (holed > 0.0) {
      vec4 pebbles = texture2D(noise, spot.xz / 1.3);
      vec3 bed = mix(asphalt, gravel, 0.25 + 0.3 * near.r) * (0.35 + 0.75 * pebbles.b + 0.3 * (pebbles.r - 0.5));
      tint = mix(tint, bed * (1.0 - 0.55 * sunk), holed);
    }

    // Earth brought by the tyres and the rain, down to a track that was never paved: two ruts, stones, and grass between them.
    if (dirt > 0.01) {
      tint = mix(tint, earth * 1.35, 0.3 * dirt * (1.0 - earthy));
      vec3 soilTint = mix(earth * 1.25, gravel, 0.2 + 0.5 * near.r) * (0.72 + 0.5 * fine.b + 0.15 * (broad.g - 0.5));
      float isTrack = smoothstep(0.7, 1.0, dirt);
      vec4 stones = texture2D(noise, spot.zx / 1.9);
      soilTint *= 1.0 + isTrack * (0.5 * smoothstep(0.62, 0.8, stones.b) - 0.25 * swept);
      float middle = isTrack * onLanes * (1.0 - smoothstep(0.08, 0.17, abs(across - 0.5) + 0.12 * (fine.r - 0.5))) * smoothstep(0.3, 0.55, near.b + 0.4 * (stones.r - 0.5));
      soilTint = mix(soilTint, grass * bloom * (0.7 + 0.6 * stones.b), 0.8 * middle);
      relief -= 0.03 * isTrack * swept;
      tint = mix(tint, soilTint, earthy);
    }
    float bite = creep * (0.15 + 0.85 * near.g) * (0.5 + fine.r);
    float soil = 1.0 - smoothstep(bite - 0.06, bite + 0.03, edge);
    tint = mix(tint, mix(earth, gravel, near.r) * (0.7 + 0.6 * fine.b), soil);
  `)
}

/** Paint that chips and gets dirty. The asphalt shows through. Without a colour, it takes the one of its corners. */
export function createRoadPaint(color: number | null, { isHatched = false, alphaMap = null as Texture | null } = {}, settings = paintSettings): MeshLambertMaterial {
  const { stripe, gap } = MARKING.zebra
  const uniforms = { paint: new Color(color ?? 0xffffff), age: settings.wear.age, dirt: settings.dirt, stripe, period: stripe + gap }
  const material = createSurface(isHatched ? 'zebra' : 'paint', 'paint', uniforms, /* glsl */ `
    vec4 grain = texture2D(noise, spot.zx / 1.7);
    float left = 0.25 * fine.g + 0.2 * near.b + 0.55 * mix(grain.r, grain.b, 0.4);
    diffuseColor.a = 0.95 * smoothstep(-0.05, 0.05, left - age - vRoad.x) * (1.0 - earthy) * (1.0 - max(holed, filled));
    tint = paint;
    #ifdef USE_COLOR
      tint *= vColor.rgb;
    #endif
    tint *= 1.0 - dirt * (0.6 * near.g + 0.4 * grain.r);
    ${isHatched ? `// Pointing the way cars go, on each side of the road.
    float slanted = vRoad.z * 0.7071 + abs(vRoad.y) * 0.7071;
    float off = abs(fract(slanted / period) - 0.5) * period - 0.5 * stripe;
    float blur = max(0.01, fwidth(slanted));
    diffuseColor.a *= mix(1.0 - smoothstep(-0.5 * blur, 0.5 * blur, off), stripe / period, smoothstep(0.3, 1.0, blur / period));` : ''}
  `)
  return Object.assign(material, { transparent: true, depthWrite: false, vertexColors: color === null, alphaMap })
}

/** What tyres left on the asphalt. Its road attribute: how strong, from -1 to 1 across the mark, metres along the road. */
export function createRubber(settings = rubberSettings): MeshLambertMaterial {
  const material = createSurface('rubber', 'paint', { rubber: new Color(settings.color), opacityAt: settings.opacity }, /* glsl */ `
    float ribs = 0.75 + 0.25 * sin(vRoad.y * 12.0);
    diffuseColor.a = opacityAt * vRoad.x * ribs * (1.0 - smoothstep(0.7, 1.0, abs(vRoad.y))) * (0.45 + 0.8 * fine.r) * (1.0 - earthy) * (1.0 - max(holed, filled));
    tint = rubber;
  `)
  return Object.assign(material, { transparent: true, depthWrite: false })
}

/** The ground around the roads, and what grows on it. */
export class GroundSurface {
  readonly material: MeshLambertMaterial
  private readonly cover: DataTexture
  private isSent = false
  /** What the graphics card has not seen yet: first column and row, then the ones after the last. */
  private readonly changed: [number, number, number, number][] = []
  private readonly cols: number
  private readonly rows: number

  constructor(private readonly layout: TerrainLayout, private readonly vegetation: Vegetation | null = null, private readonly measured: Canopy | null = null, settings = groundSettings) {
    const { cols, rows, cell, originX, originZ } = layout
    this.cols = Math.ceil((cols * cell) / COVER_CELL)
    this.rows = Math.ceil((rows * cell) / COVER_CELL)
    this.cover = new DataTexture(new Uint8Array(LEVELS * this.cols * this.rows), this.cols, this.rows)
    this.cover.magFilter = this.cover.minFilter = LinearFilter
    this.cover.needsUpdate = true
    this.cover.onUpdate = () => (this.isSent = true)

    this.sow()

    const { grass, dryGrass, litter, earth, rock, gravel, moss, gravelWidth, leavesWidth, mossWidth, contrast, canopy, plot, furrow } = settings
    const asUp = (degrees: number[]) => degrees.map((angle) => Math.cos(MathUtils.degToRad(angle)))
    const uniforms = {
      cover: this.cover,
      coverArea: [originX, originZ, this.cols * COVER_CELL, this.rows * COVER_CELL],
      ...Object.fromEntries(Object.entries({ grass, dryGrass, litter, earth, rock, gravel, moss, canopy }).map(([key, color]) => [key, new Color(color)])),
      earthSlope: asUp(settings.earthSlope),
      rockSlope: asUp(settings.rockSlope),
      gravelWidth,
      leavesWidth,
      mossWidth,
      undergrowth: settings.undergrowth,
      contrast,
      plot,
      furrow,
    }
    this.material = createSurface('ground', 'ground', uniforms, /* glsl */ `
      float blot = near.r - 0.5;
      tint = mix(grass, dryGrass, smoothstep(0.35, 0.75, broad.r + 0.5 * blot));
      tint *= bloom;
      tint = mix(tint, earth, smoothstep(0.68, 0.8, near.g + 0.3 * (fine.r - 0.5)));
      vec4 grown = texture2D(cover, (spot.xz - coverArea.xy) / coverArea.zw);
      vec3 bed = mix(mix(litter, grass * bloom, undergrowth), litterTint, 0.85 * fallen * smoothstep(0.05, 0.4, grown.g + 0.25 * (fine.g - 0.5)));
      tint = mix(tint, bed, 0.85 * smoothstep(0.25, 0.6, grown.r + 0.7 * blot));
      // Too far from the roads for trees: the ground takes the colour of their tops.
      float forest = smoothstep(0.2, 0.4, grown.b + 0.25 * blot) * (1.0 - smoothstep(0.1, 0.4, grown.r));
      if (forest > 0.0) {
        vec4 tops = texture2D(noise, spot.xz / 61.0);
        vec3 leafy = leaves * vec3(0.9, 0.65 + 0.8 * tops.r, 0.9);
        tint = mix(tint, mix(canopy, leafy, smoothstep(0.62, 0.85, grown.b + 0.3 * (tops.g - 0.5))) * (0.5 + 0.7 * tops.b), forest);
      }
      float crops = smoothstep(0.25, 0.4, grown.a + 0.15 * blot) * smoothstep(1.5, 3.5, edge);
      if (crops > 0.0) {
        // Plots side by side, each with its own crop: bare, growing or cut. Then the furrows, until they are too thin to be seen.
        vec2 turned = vec2(0.94 * spot.x + 0.34 * spot.z, 0.94 * spot.z - 0.34 * spot.x);
        vec4 own = textureLod(noise, (floor(turned / plot) + 0.5) / ${NOISE_SIZE}.0, 0.0);
        vec3 crop = mix(earth, fieldTint, own.a < 0.3 ? 0.15 : own.a < 0.75 ? 1.0 : 0.6) * (0.85 + 0.3 * own.b);
        crop *= 1.0 + 0.3 * sin(6.2832 * turned.x / furrow) * (1.0 - smoothstep(0.2, 0.6, fwidth(turned.x) / furrow));
        crop = mix(crop, paddyTint * (0.9 + 0.2 * own.b), smoothstep(0.6, 0.85, grown.a));
        vec2 border = (0.5 - abs(fract(turned / plot) - 0.5)) * plot;
        tint = mix(tint, crop, crops * smoothstep(0.3, 0.8, min(border.x, border.y)));
      }
      float level = up + 0.12 * blot;
      tint = mix(tint, earth, smoothstep(earthSlope.x, earthSlope.y, level));
      tint = mix(tint, rock, smoothstep(rockSlope.x, rockSlope.y, level));
      float isLeaves = max(0.0, -vRoad.y);
      tint = mix(tint, mix(litter, litterTint, 0.7 * fallen) * (0.75 + 0.6 * fine.g), isLeaves * (1.0 - smoothstep(0.3 * leavesWidth, leavesWidth, edge + blot * leavesWidth)));
      tint = mix(tint, moss, isLeaves * smoothstep(0.35, 0.6, broad.b + near.b - 0.5) * (1.0 - smoothstep(0.3 * mossWidth, mossWidth, edge)));
      float width = mix(gravelWidth.x * (1.0 - 0.7 * isLeaves), gravelWidth.y, max(0.0, vRoad.y)) * (0.3 + 1.4 * near.g) * (0.6 + 0.8 * fine.r);
      tint = mix(gravel, tint, smoothstep(0.5 * width, 1.2 * width, edge));
      tint *= 1.0 + contrast * (broad.g + near.b + fine.b - 1.5);
    `)
  }

  /** Density of the trees around a spot, 0 to 1. */
  treesAt(x: number, z: number): number {
    return this.levelAt(x, z, 0)
  }

  /** The same for those that lose their leaves. */
  leafyAt(x: number, z: number): number {
    return this.levelAt(x, z, 1)
  }

  private levelAt(x: number, z: number, level: number): number {
    const [col, row] = this.cellOf(x, z)
    return col < 0 || row < 0 || col >= this.cols || row >= this.rows ? 0 : this.levels[LEVELS * (row * this.cols + col) + level]! / 255
  }

  private get levels(): Uint8Array {
    return this.cover.image.data as Uint8Array
  }

  /** The real forests and fields, everywhere or in an area in metres. By number rather than by name: there are millions of cells. */
  sow(area?: Area): void {
    if (!this.vegetation) return
    const { vegetation: { layout, kinds }, measured: canopy } = this
    const [left, top, right, bottom] = area ? this.cellsOf(area) : [0, 0, this.cols, this.rows]
    const [forest, crops] = [FOREST, CROPS].map((values) => PLANTS.map((plant) => values[plant] ?? 0)) as [number[], number[]]
    const { levels } = this
    const share = COVER_CELL / layout.cell
    for (let row = top; row < bottom; row++) {
      const start = Math.min(layout.rows - 1, Math.floor((row + 0.5) * share)) * layout.cols
      for (let col = left, i = LEVELS * (row * this.cols + left); col < right; col++, i += LEVELS) {
        const kind = kinds[start + Math.min(layout.cols - 1, Math.floor((col + 0.5) * share))]!
        // The map names the trees, the picture from space says where they stand.
        const isWooded = !canopy || canopy.isWooded(this.layout.originX + (col + 0.5) * COVER_CELL, this.layout.originZ + (row + 0.5) * COVER_CELL)
        levels[i + 2] = !isWooded ? 0 : forest[kind]! || (canopy && !crops[kind] ? MIXED : 0)
        levels[i + 3] = crops[kind]!
      }
    }
  }

  /** Has an area sent to the graphics card, and what its trees shade around it. */
  refresh({ left, right, top, bottom }: Area): void {
    const [c0, r0, c1, r1] = this.cellsOf({ left: left - COVER_CELL, right: right + COVER_CELL, top: top - COVER_CELL, bottom: bottom + COVER_CELL })
    if (c1 <= c0 || !this.isSent) return // not yet: it goes whole the first time
    this.changed.push([c0, r0, c1, r1])
  }

  /**
   * To call before drawing. Each area goes in a small picture of its own: with the update ranges of three.js, Firefox copies the
   * whole texture, tens of megabytes, for each row.
   */
  send(renderer: WebGLRenderer): void {
    for (const [c0, r0, c1, r1] of this.changed.splice(0)) {
      const [cols, rows] = [c1 - c0, r1 - r0]
      const part = new Uint8Array(LEVELS * cols * rows)
      for (let row = 0; row < rows; row++) {
        const start = LEVELS * ((r0 + row) * this.cols + c0)
        part.set(this.levels.subarray(start, start + LEVELS * cols), LEVELS * cols * row)
      }
      renderer.copyTextureToTexture(new DataTexture(part, cols, rows), this.cover, null, new Vector2(c0, r0))
    }
  }

  /** First column and row of an area, then the ones after its last. */
  private cellsOf({ left, right, top, bottom }: Area): [number, number, number, number] {
    const [[c0, r0], [c1, r1]] = [this.cellOf(left, top), this.cellOf(right - 0.01, bottom - 0.01)]
    return [Math.max(0, c0), Math.max(0, r0), Math.min(this.cols, c1 + 1), Math.min(this.rows, r1 + 1)]
  }

  /** No forest painted within `reach` metres: there, the trees are real ones. */
  thin(x: number, z: number, reach: number, area?: Area): void {
    const [col, row] = this.cellOf(x, z)
    const [left, top, right, bottom] = area ? this.cellsOf(area) : [0, 0, this.cols, this.rows]
    const cells = Math.floor(reach / COVER_CELL)
    for (let r = Math.max(top, row - cells); r <= Math.min(bottom - 1, row + cells); r++) {
      const half = Math.floor(Math.sqrt(cells ** 2 - (r - row) ** 2))
      for (let c = Math.max(left, col - half); c <= Math.min(right - 1, col + half); c++) this.levels[LEVELS * (r * this.cols + c) + 2] = 0
    }
  }

  private cellOf(x: number, z: number): [col: number, row: number] {
    return [Math.floor((x - this.layout.originX) / COVER_CELL), Math.floor((z - this.layout.originZ) / COVER_CELL)]
  }

  /** A tree, and the ground it covers. */
  plant(x: number, z: number, isLeafy = false): void {
    const data = this.levels
    const [col, row] = this.cellOf(x, z)
    for (const dc of [-1, 0, 1]) {
      for (const dr of [-1, 0, 1]) {
        const [c, r] = [col + dc, row + dr]
        if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue
        const i = LEVELS * (r * this.cols + c)
        const shade = COVER_BY_TREE[Math.abs(dc) + Math.abs(dr)]!
        data[i] = Math.min(255, data[i]! + shade)
        if (isLeafy) data[i + 1] = Math.min(255, data[i + 1]! + shade)
      }
    }
  }
}

const GRIME = /* glsl */ `
  tint = concrete * (0.72 + 0.3 * broad.r + 0.25 * near.b);
  float along = vRoad.z;
  float side = REACH - vRoad.x;
`.replace('REACH', REACH.toFixed(1))
/** 1 on the thin line between two pieces of this length. Fades with distance rather than flicker. */
const JOINT = /* glsl */ `(at, size, width) (1.0 - smoothstep(width, width + fwidth(at), abs(fract((at) / (size) + 0.5) - 0.5) * (size))) * min(1.0, (width) * 3.0 / fwidth(at))`

export type ConcreteKind = 'sidewalk' | 'gutter' | 'covered' | 'concrete' | 'stone' | 'net'

const CONCRETE: Record<ConcreteKind, string> = {
  sidewalk: /* glsl */ `
    if (vRoad.x > 0.0) {
      float isKerb = 1.0 - step(0.2, side);
      tint = mix(tint, kerb * (0.8 + 0.35 * near.b), isKerb);
      float slabs = max(JOINT(along, slab, 0.006), JOINT(side - 0.2, slab, 0.006));
      tint *= 1.0 - 0.3 * mix(slabs, max(JOINT(along, kerbLength, 0.012), step(0.19, side)), isKerb);
      float across = abs(side - vRoad.y);
      if (vRoad.y > 0.0 && across < 0.5 * tactileWidth) {
        vec2 bump = fract(vec2(along, side - vRoad.y) / 0.06) - 0.5;
        tint = tactile * (0.75 + 0.3 * near.b) * (1.0 + 0.25 * (1.0 - smoothstep(0.2, 0.35, length(bump))) * min(1.0, 0.03 / fwidth(along)));
      }
    }`,
  // A flat apron, then a channel that keeps earth and leaves.
  gutter: /* glsl */ `
    tint *= 1.0 - 0.45 * JOINT(along, gutterLength, 0.012);
    float channel = smoothstep(0.1, 0.13, side) * (1.0 - smoothstep(0.33, 0.36, side));
    tint = mix(tint, earth * (0.5 + 0.5 * fine.b), channel * (0.55 + 0.45 * smoothstep(0.35, 0.6, near.r)));
    tint *= 1.0 - 0.45 * channel * (1.0 - smoothstep(0.13, 0.24, side)); // in the shadow of its edge`,
  covered: /* glsl */ `
    float isGrate = step(fract(along / grateEvery), lidLength / grateEvery);
    float inside = step(0.05, side) * (1.0 - step(0.42, side));
    float bars = smoothstep(0.35, 0.65, abs(fract(along / 0.05) - 0.5) * 2.0);
    tint = mix(tint, vec3(0.03) + 0.12 * mix(0.5, bars, min(1.0, 0.02 / fwidth(along))), isGrate * inside);
    float hole = step(abs(side - 0.24), 0.05) * JOINT(along, lidLength, 0.02);
    tint *= 1.0 - (1.0 - isGrate) * max(0.5 * JOINT(along, lidLength, 0.006), 0.8 * hole);
    tint *= 1.0 - 0.4 * step(0.44, side);`,
  // Poured in one go after another, with dark streaks where water runs.
  concrete: /* glsl */ `
    float streak = texture2D(noise, vec2(along / 9.0, spot.y / 60.0)).g;
    tint *= 1.0 - 0.35 * smoothstep(0.5, 0.8, streak);
    tint *= 1.0 - 0.3 * max(JOINT(spot.y, pour, 0.012), JOINT(along, pour * 4.0, 0.012));`,
  // Square stones on their corner, as Japan builds them.
  stone: /* glsl */ `
    vec2 turned = vec2(along + spot.y, along - spot.y) * 0.7071;
    vec4 own = textureLod(noise, (floor(turned / stone + 0.5) + 0.5) / ${NOISE_SIZE}.0, 0.0);
    tint *= 0.8 + 0.4 * mix(0.5, own.a, min(1.0, 0.1 / fwidth(along)));
    tint *= 1.0 - 0.35 * max(JOINT(turned.x, stone, 0.018), JOINT(turned.y, stone, 0.018));
    tint = mix(tint, moss, 0.6 * smoothstep(0.55, 0.75, near.g));`,
  // Bare rock behind steel wire.
  net: /* glsl */ `
    tint = rock * (0.6 + 0.5 * broad.g + 0.35 * near.r);
    vec2 wire = vec2(along + spot.y, along - spot.y) * 0.7071;
    tint = mix(tint, kerb * 0.8, 0.45 * max(JOINT(wire.x, 0.12, 0.004), JOINT(wire.y, 0.12, 0.004)));
    tint = mix(tint, kerb, 0.8 * max(JOINT(along, cables, 0.012), JOINT(spot.y, cables, 0.012)));`,
}

export function createConcrete(kind: ConcreteKind, settings = concreteSettings): MeshLambertMaterial {
  const { color, kerb, tactile, ...sizes } = settings
  const { earth, moss, rock } = groundSettings
  const colors = Object.fromEntries(Object.entries({ concrete: color, kerb, tactile: tactile.color, earth, moss, rock }).map(([key, value]) => [key, new Color(value)]))
  return createSurface(kind, 'concrete', { ...colors, ...sizes, tactileWidth: tactile.width }, GRIME + CONCRETE[kind], `#define JOINT${JOINT}`)
}

/** Lets the snow settle on a material that is not one of these surfaces: a roof, a tree. `slope`: how much a face must look up, none and full. */
export function holdSnow<Matt extends MeshLambertMaterial>(material: Matt, slope: [none: number, full: number], most: number): Matt {
  const numbers = [...slope, most].map((value) => value.toFixed(2))
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, groundWeather)
    shader.vertexShader = `${GROUND_AT}varying float vSnow;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 placed = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        placed = instanceMatrix * placed;
      #endif
      vSnow = groundAt((modelMatrix * placed).y).z;`,
    )
    shader.fragmentShader = `varying float vSnow;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      if (vSnow > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${snowSettings.color.join(', ')}), ${numbers[2]} * vSnow * smoothstep(${numbers[0]}, ${numbers[1]}, inverseTransformDirection(normal, viewMatrix).y));`,
    )
  }
  material.customProgramCacheKey = () => `snow ${numbers.join(' ')}`
  return material
}
