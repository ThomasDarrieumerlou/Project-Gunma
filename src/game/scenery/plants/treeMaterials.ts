// How trees look: up close with their branches, and from afar as pictures of the very same ones.
import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, OrthographicCamera, Scene, ShaderMaterial, Sphere, Vector3, Vector4,
  WebGLRenderTarget, type WebGLRenderer,
} from 'three'
import { windSettings } from '../../weather/wind'
import { holdSnow } from '../surfaces'
import { createLeafPicture, LEAF_CELLS, LEAF_GRID } from './leafPicture'
import { foliageSettings } from './plantSettings'
import { canBeBare, familyOf, slenderOf, TREE_SHAPES, treeShapes } from './treeShapes'

const PICTURE = [128, 256] as const // pixels of a tree seen from afar
const VIEWS = 8 // sides from which each is seen
const COLUMNS = 2 // shapes on a line of the picture
const FRAME = [1.08, 1.02] as const // what a picture shows, in radii to each side and in heights
/** Heights where the outline of a picture bends, and its half widths there for each family: nothing is drawn outside. */
const OUTLINE_AT = [0, 0.24, 0.42, 1] as const
const OUTLINES: Record<ReturnType<typeof familyOf>, [number, number, number, number]> = {
  cedar: [0.3, 1, 1, 0.34],
  pine: [0.2, 0.3, 1, 0.8],
  round: [0.2, 0.45, 1, 0.9],
  birch: [0.2, 0.25, 0.95, 0.8],
  bamboo: [0.5, 0.55, 0.9, 0.95],
  bush: [0.95, 1, 1, 0.8],
}
const MARGIN = 8 // metres: each tree changes at its own distance, not all on one line
const CHANGE = 5 // metres to grow the real branches in front of the picture, then as many for the picture to go

/** Which line and side of the picture a shape has, with its leaves and without. */
const places: { leafy: number; bare: number }[] = []
let next = 0
for (const shape of TREE_SHAPES) {
  const leafy = next++
  places.push({ leafy, bare: canBeBare(shape) ? next++ : leafy })
}
const LINES = Math.ceil(next / COLUMNS)
const GRID = [VIEWS * COLUMNS, LINES] as const

/** Where the player looks from, then metres to the pictures. And how many trees have lost their leaves, 0 to 1. */
export const treeState = {
  viewer: { value: new Vector4(0, 0, 0, 0) },
  bare: { value: 0 },
}

const vec3 = (color: number) => `vec3(${new Color(color).toArray().map((n) => n.toFixed(4)).join(', ')})`
const SHAPES = `
const vec3 BARKS[${TREE_SHAPES.length}] = vec3[](${TREE_SHAPES.map((shape) => vec3(foliageSettings.bark[familyOf(shape)])).join(', ')});
const vec3 GREENS[${TREE_SHAPES.length}] = vec3[](${TREE_SHAPES.map((shape) => vec3(foliageSettings.green[familyOf(shape)])).join(', ')});
`
/** All that makes a tree its own comes from where it stands: its side, its width, how it leans, its colour. The picture and the real one agree. */
const LUCK = /* glsl */ `
  vec2 root = floor(instanceMatrix[3].xz);
  vec2 luck = fract(sin(vec2(dot(root, vec2(12.9898, 78.233)), dot(root, vec2(39.346, 11.135)))) * 437.585);
  vec2 more = fract(sin(vec2(dot(root, vec2(26.651, 47.113)), dot(root, vec2(61.177, 8.921)))) * 311.713);
  int shape = int(instanceColor.x * 255.0 + 0.5);
  vBark = BARKS[shape] * (0.8 + 0.4 * more.x);
  vGreen = GREENS[shape];
  vHue = vec3(0.9 + 0.2 * more.y, 1.0, 0.8 + 0.4 * luck.y) * (0.86 + 0.28 * more.x);
  float edge = viewer.w - ${MARGIN.toFixed(1)} * luck.x;
  float away = distance(viewer.xyz, instanceMatrix[3].xyz);
  float grown = 1.0 - smoothstep(edge - ${CHANGE.toFixed(1)}, edge, away);
  bool isBare = instanceColor.y > 0.5 && bare > 0.1 + 0.8 * luck.y;
  vec3 size = vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2]);
  float turn = 6.28318 * more.x;
  float slim = 0.8 + 0.2 * more.y;
  vec2 tilt = 0.16 * (vec2(luck.y, more.y) - 0.5);
`
/** Of a point at `share` of the height, in metres. More at the top, each tree in its own time. */
const SWAY = (share: string) => {
  const { lean, swing } = windSettings.trees
  return `sway.xy * (${lean.toFixed(2)} + ${swing.toFixed(2)} * (0.7 * sin(sway.z * (1.1 + 0.5 * luck.x) + 6.28 * luck.y) + 0.3 * sin(sway.z * 2.7 + 6.28 * luck.x))) * ${share} * ${share}`
}
const VARYINGS = 'varying vec2 vLeaf;\nvarying float vShade;\nvarying vec3 vBark, vGreen, vHue;\n'
const HEAD = 'uniform vec3 sway;\nuniform vec4 viewer;\nuniform float bare;\n' + VARYINGS

/** `instanceColor` holds no colour: the shape, 1 for leaves that follow the seasons, then a shade. */
const COLOR = /* glsl */ `
  float tone = seen.r / seen.a * vShade;
  float isLeaf = step(0.5, seen.g / seen.a);
  vec3 green = vGreen * (0.75 + 0.5 * vColor.z);
  vec3 foliage = mix(green, leaves * vec3(0.95, 0.7 + 0.7 * vColor.z, 0.9), step(0.5, vColor.y)) * vHue;
  // Warm in the light, cold in the shade.
  foliage *= mix(tones.x, tones.y, tone) * mix(vec3(0.86, 0.96, 1.14), vec3(1.07, 1.03, 0.86), smoothstep(0.1, 0.7, tone));
  diffuseColor.rgb = mix(vBark * (0.45 + 1.1 * tone), foliage, isLeaf);
`

const uniforms = { tones: { value: foliageSettings.tones }, ...treeState }
const COLORS = 'uniform vec3 leaves;\nuniform vec2 tones;\n'

/** Both faces of a leaf get the light of its tree, not of its own side. */
const NORMAL = 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;'

function createMaterial(name: string, picture: { value: unknown }, change: (shader: { vertexShader: string; fragmentShader: string }) => void): MeshLambertMaterial {
  const material = holdSnow(new MeshLambertMaterial({ side: DoubleSide, dithering: true }), [-0.1, 0.5], 0.7)
  const { onBeforeCompile: settle } = material
  material.onBeforeCompile = (shader, renderer) => {
    settle.call(material, shader, renderer)
    Object.assign(shader.uniforms, uniforms, { leafPicture: picture })
    shader.vertexShader = HEAD + SHAPES + shader.vertexShader
    shader.fragmentShader = `${COLORS}uniform sampler2D leafPicture;\n${VARYINGS}${shader.fragmentShader}`.replace('#include <normal_fragment_begin>', NORMAL)
    change(shader)
  }
  material.customProgramCacheKey = () => name
  return material
}

/** Without leaves: twigs instead of each clump, and nothing dark inside. */
const TWIGS = `fract(vLeaf * vec2(${LEAF_GRID.map((n) => n.toFixed(1)).join(', ')})) / vec2(${LEAF_GRID.map((n) => n.toFixed(1)).join(', ')}) + vec2(${LEAF_CELLS.twigs.map((at, i) => (at / LEAF_GRID[i]!).toFixed(4)).join(', ')})`
const IS_SHADE = `floor(vLeaf.x * ${LEAF_GRID[0].toFixed(1)}) == ${LEAF_CELLS.shade[0].toFixed(1)}`

/** Real branches. For `NearTrees`. */
export function createCloseTreeMaterial(): MeshLambertMaterial {
  return createMaterial('close tree', { value: sharedLeaves() }, (shader) => {
    shader.vertexShader = `attribute vec4 leaf;\n${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>', `${LUCK}
        mat2 round_ = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
        vec3 objectNormal = normal;
        objectNormal.xz = round_ * objectNormal.xz;
        objectNormal *= size; // the instance divides by it`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        // The wood and the dark inside come out of the trunk last, once there are leaves to hide them.
        transformed.xz = round_ * transformed.xz * slim * (leaf.x == 0.0 ? smoothstep(0.75, 1.0, grown) : 1.0);
        // Clump after clump.
        float late = 0.6 * fract(dot(position, vec3(17.0, 31.0, 23.0)));
        vec2 corner = leaf.xy * mix(1.0, slim, 0.5) * smoothstep(late, late + 0.4, grown);
        vLeaf = leaf.zw;
        vShade = 0.8 + 0.2 * normal.y;
        if (isBare) {
          if (vLeaf.y < 0.5) vLeaf = ${TWIGS};
          else if (${IS_SHADE}) transformed = vec3(0.0);
        }
        transformed.xz += tilt * position.y;
        if (grown <= 0.0) transformed = vec3(0.0);
        transformed.xz += (${SWAY('position.y')}) / size.x;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        // The leaves face the eye, and shiver.
        float shiver = 0.05 * min(1.0, length(sway.xy) * 2.0 + 0.2) * sin(sway.z * 3.1 + 9.0 * dot(position, vec3(3.0, 7.0, 5.0)));
        corner = vec2(corner.x - shiver * corner.y, corner.y + shiver * corner.x);
        mvPosition.xy += corner * size.x;
        gl_Position = projectionMatrix * mvPosition;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      vec4 seen = texture2D(leafPicture, vLeaf);
      if (seen.a < 0.45) discard;
      ${COLOR}`)
  })
}

const FAR = 'varying float vIsAbove, vGone, vSide;\nvarying vec2 vAcross;\n'
/** The light falls on a picture as on the leaves it shows: it knows how much each looks up. */
const FAR_NORMAL = /* glsl */ `
  float lookUp = 2.0 * seen.b / seen.a - 1.0;
  float flat_ = sqrt(max(0.0, 1.0 - lookUp * lookUp));
  float aside = clamp(1.2 * vSide, -0.95, 0.95);
  vec2 toEye = vec2(-vAcross.y, vAcross.x);
  vec2 level = (vAcross * aside + toEye * sqrt(1.0 - aside * aside)) * flat_;
  vec3 normal = normalize((viewMatrix * vec4(level.x, lookUp, level.y, 0.0)).xyz);
  vec3 nonPerturbedNormal = normal;
`

const farPicture = { value: null as unknown }

/** A picture that turns towards the eye. From above, for the map, a disc. */
export function createFarTreeMaterial(): MeshLambertMaterial {
  const [wide, tall] = FRAME.map((value) => value.toFixed(2))
  return createMaterial('far tree', farPicture, (shader) => {
    const outlines = TREE_SHAPES.map((shape) => `vec4(${OUTLINES[familyOf(shape)].map((n) => n.toFixed(2)).join(', ')})`).join(', ')
    shader.vertexShader = `${FAR}const vec2 PLACES[${TREE_SHAPES.length}] = vec2[](${places.map(({ leafy, bare }) => `vec2(${leafy.toFixed(1)}, ${bare.toFixed(1)})`).join(', ')});\nconst vec4 OUTLINES[${TREE_SHAPES.length}] = vec4[](${outlines});\n${shader.vertexShader}`
      .replace('#include <beginnormal_vertex>', `${LUCK}
        vec2 drawn = vec2(position.x * (isOrthographic ? 1.0 : OUTLINES[shape][int(position.z)]), position.y);
        vec2 eye = cameraPosition.xz - instanceMatrix[3].xz;
        eye /= max(0.01, length(eye));
        vec2 across = vec2(eye.y, -eye.x);
        vec3 objectNormal = vec3(0.0, 1.0, 0.0) * size;`)
      .replace('#include <begin_vertex>', `
        // Gone once the real one is there.
        vGone = isOrthographic ? 0.0 : 1.0 - smoothstep(edge - ${(2 * CHANGE).toFixed(1)}, edge - ${CHANGE.toFixed(1)}, away);
        vec3 transformed = vec3(across.x * drawn.x * ${wide} * slim, drawn.y * ${tall}, across.y * drawn.x * ${wide} * slim);
        if (isOrthographic) transformed = vec3(drawn.x, 0.8, 1.0 - 2.0 * drawn.y);
        else if (vGone >= 1.0) transformed = vec3(0.0);
        else transformed.xz += tilt * drawn.y + (${SWAY('drawn.y')}) / size.x;
        vIsAbove = isOrthographic ? 1.0 : 0.0;
        // The side of the tree that faces the eye.
        float view = mod(floor((turn - atan(eye.x, eye.y)) * ${(VIEWS / (2 * Math.PI)).toFixed(5)} + 0.5), ${VIEWS.toFixed(1)});
        float at = isBare ? PLACES[shape].y : PLACES[shape].x;
        vec2 cell = vec2(view + ${VIEWS.toFixed(1)} * mod(at, ${COLUMNS.toFixed(1)}), floor(at / ${COLUMNS.toFixed(1)}));
        vLeaf = isOrthographic ? drawn : (cell + vec2(0.5 + 0.49 * drawn.x, 0.004 + 0.992 * drawn.y)) / vec2(${GRID.map((n) => n.toFixed(1)).join(', ')});
        vShade = 1.0;
        vAcross = across;
        vSide = drawn.x;`)
    shader.fragmentShader = `${FAR}${shader.fragmentShader}`.replace(NORMAL, FAR_NORMAL).replace('#include <color_fragment>', `
      vec4 seen = texture2D(leafPicture, vLeaf);
      // A smaller picture loses its thin parts: they count for more, or the forest would thin out with the distance.
      vec2 dots = fwidth(vLeaf) * vec2(${GRID[0] * PICTURE[0]}.0, ${GRID[1] * PICTURE[1]}.0);
      float thick = 1.0 + 0.3 * max(0.0, log2(max(dots.x, dots.y)));
      if (vIsAbove > 0.5) seen = length(vec2(vLeaf.x, 2.0 * vLeaf.y - 1.0)) < 0.95 ? vec4(0.45, 1.0, 1.0, 1.0) : vec4(0.0);
      if (seen.a * thick < 0.4 || seen.r < 1.05 * vGone * seen.a) discard; // the dark leaves go first
      ${COLOR}`)
  })
}

/** Six triangles for a whole tree. x: side, y: height, z: which bend of the outline. */
export function createFarTree(): BufferGeometry {
  const geometry = new BufferGeometry()
  const points = OUTLINE_AT.flatMap((y, i) => [-1, y, i, 1, y, i])
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(points), 3))
  geometry.setAttribute('normal', new BufferAttribute(Float32Array.from(points, (_, i) => (i % 3 === 2 ? 1 : 0)), 3))
  geometry.setIndex([0, 2, 4].flatMap((i) => [i, i + 1, i + 2, i + 1, i + 3, i + 2]))
  geometry.boundingSphere = new Sphere(new Vector3(0, 0.5, 0), 1.2) // it turns
  return geometry
}

/** Takes the picture of each shape. Once, before the first image of the game. Free it with `dispose`. */
export function photographTrees(renderer: WebGLRenderer): WebGLRenderTarget {
  const target = new WebGLRenderTarget(GRID[0] * PICTURE[0], GRID[1] * PICTURE[1], { generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter })
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { leafPicture: { value: sharedLeaves() }, slender: { value: 1 }, turn: { value: 0 }, isBare: { value: false } },
    vertexShader: /* glsl */ `
      attribute vec4 leaf;
      uniform float slender, turn;
      uniform bool isBare;
      varying vec2 vLeaf;
      varying float vShade, vUp;
      void main() {
        vec3 at = position;
        at.xz = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * at.xz;
        vUp = normalize(normal).y;
        vLeaf = leaf.zw;
        vShade = 0.8 + 0.2 * normal.y;
        if (isBare && vLeaf.y < 0.5) vLeaf = ${TWIGS};
        else if (isBare && ${IS_SHADE}) at = vec3(0.0);
        at.xy += leaf.xy * vec2(1.0, slender);
        gl_Position = vec4(at.x / ${FRAME[0].toFixed(2)}, 2.0 * at.y / ${FRAME[1].toFixed(2)} - 1.0, -0.4 * at.z, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D leafPicture;
      varying vec2 vLeaf;
      varying float vShade, vUp;
      void main() {
        vec4 seen = texture2D(leafPicture, vLeaf);
        if (seen.a < 0.45) discard;
        gl_FragColor = vec4(seen.r / seen.a * vShade, step(0.5, seen.g / seen.a), 0.5 + 0.5 * vUp, 1.0);
      }`,
  })
  const [scene, camera] = [new Scene(), new OrthographicCamera()]
  const [color, alpha] = [renderer.getClearColor(new Color()), renderer.getClearAlpha()]
  const { autoClear } = renderer
  renderer.setClearColor(0, 0)
  renderer.setRenderTarget(target)
  renderer.clear()
  renderer.autoClear = false
  TREE_SHAPES.forEach((shape, i) => {
    const mesh = new Mesh(treeShapes[shape].build(), material)
    mesh.frustumCulled = false
    scene.add(mesh)
    material.uniforms.slender!.value = slenderOf(shape)
    const { leafy, bare } = places[i]!
    for (const place of new Set([leafy, bare])) {
      material.uniforms.isBare!.value = place !== leafy
      for (let view = 0; view < VIEWS; view++) {
        material.uniforms.turn!.value = (view / VIEWS) * 2 * Math.PI
        target.viewport.set((view + VIEWS * (place % COLUMNS)) * PICTURE[0], Math.floor(place / COLUMNS) * PICTURE[1], ...PICTURE)
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
      }
    }
    scene.clear()
    mesh.geometry.dispose()
  })
  renderer.setRenderTarget(null)
  renderer.autoClear = autoClear
  renderer.setClearColor(color, alpha)
  material.dispose()
  farPicture.value = target.texture
  return target
}

let leafPicture: ReturnType<typeof createLeafPicture> | undefined
/** One picture for every game: it takes a moment to draw. */
const sharedLeaves = () => (leafPicture ??= createLeafPicture())
