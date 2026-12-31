import { FramebufferTexture, LinearFilter, LinearMipmapLinearFilter, Matrix3, ShaderMaterial, Vector2, Vector3, type Color, type Texture, type WebGLRenderer } from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js'
import { drawings } from './drawing'
import { cameraSettings } from './cameraSettings'
import type { Forces } from './Droplets'
import { screenSettings, type ScreenWeather } from './ScreenWeather'
import { WaterMap } from './WaterMap'

/** The glass that gets wet: the lens of the camera, or a windscreen. */
export interface Glass {
  /** From the picture, -1 to 1 both ways, to places on the glass: in metres, or in heights of the picture. */
  toGlass: Matrix3
  /** Half width, foot and top. */
  size: Vector3
  /** Each one: where it turns, across and up, its length. Without any, x is left out. */
  wipers: Vector3[]
  /** Radians they sweep, from lying towards +x. -1 across when they lie the other way. */
  sweep: number
  side: number
}

/** One picture to finish. */
export interface Shot {
  /** How much the speed is felt, 0 to 1. */
  rush: number
  /** Height of where the road vanishes, 0 to 1. */
  horizon: number
  isBehindCar: boolean
  /** What gets wet: the lens when null. */
  glass: Glass | null
  /** Light of the sky. */
  glow: Color
  forces: Forces
  delta: number
}

/** Softens the edges it finds in the picture, without its `main`. Its full strength would blur the small letters. */
const SMOOTHING = FXAAShader.fragmentShader.slice(FXAAShader.fragmentShader.indexOf('#define EDGE_STEP_COUNT'), FXAAShader.fragmentShader.lastIndexOf('void main()')).replace('_SubpixelBlending = 1.0', '_SubpixelBlending = 0.6')

const fragmentShader = /* glsl */ `
  ${SMOOTHING}
  uniform bool smooths;
  uniform vec3 drawing; // ink, flat tones, depth
  uniform sampler2D picture;
  uniform float strength, lens, carLens, horizon;
  varying vec2 at;
  const vec2 CAR = vec2(0.5, 0.33);
  const vec2 CAR_SIZE = vec2(0.17, 0.22);
  const int SAMPLES = 12;

  #ifdef WET
    uniform sampler2D waterMap; // how thick the water is
    uniform mat3 toGlass;
    uniform vec3 size, glow, wipers[2];
    uniform float water, flakes, frost, run, blown, beat, sweep, side, period, cycle, moving;
    uniform bool isLens;

    // After Dave Hoskins, "Hash without Sine".
    vec4 hash(vec3 p) {
      vec4 q = fract(p.xyzx * vec4(0.1031, 0.1030, 0.0973, 0.1099));
      q += dot(q, q.wzxy + 33.33);
      return fract((q.xxyz + q.yzzw) * q.zywx);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
      return mix(mix(hash(vec3(i, 1.0)).x, hash(vec3(i + vec2(1, 0), 1.0)).x, f.x), mix(hash(vec3(i + vec2(0, 1), 1.0)).x, hash(vec3(i + vec2(1, 1), 1.0)).x, f.x), f.y);
    }

    /** Which way the water goes at a spot: down, or where the air pushes it. */
    vec2 wayAt(vec2 g) {
      vec2 air = isLens ? g - vec2(0.0, horizon - 0.5) : vec2(g.x * 0.5, 1.0); // away from where the car goes, or up the windscreen
      return normalize(mix(vec2(0.001, -1.0), air / (length(air) + 0.001), blown));
    }

    /** Flakes that stay where they hit, or creep with the air: one at most per square. xy: from the middle of the drop, -1 to 1. z: 0 outside, 1 in the middle. */
    vec3 beads(vec2 g, float wide, float level, float seed, float grown) {
      vec2 id = floor(g / wide), f = fract(g / wide) - 0.5;
      float born = hash(vec3(id, seed)).x, age = beat * 0.3 * (0.6 + 0.8 * born) + born * 37.0;
      vec4 q = hash(vec3(id, seed + 1.0 + mod(floor(age), 97.0)));
      if (q.w > level) return vec3(0.0);
      age = fract(age);
      vec2 way = wayAt((id + 0.5) * wide);
      vec2 p = f - (q.xy - 0.5) * 0.4 - way * blown * 0.32 * (age - 0.5);
      p -= way * dot(p, way) * 0.35 * blown; // stretched by the air
      float radius = mix(0.09, 0.24, q.z * q.z) * smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(0.6, 1.0, age)) * grown;
      vec2 d = p / max(radius, 0.001);
      d *= 1.0 + 0.05 * sin(3.0 * atan(d.y, d.x) + 40.0 * q.x) + 0.08 * sin(2.0 * atan(d.y, d.x) + 70.0 * q.y); // none is a perfect disc
      return vec3(d, max(0.0, 1.0 - dot(d, d)));
    }

    /** Wet flakes that run along y, towards the top when way is 1. Each one leaves small beads behind. */
    vec3 runners(vec2 g, float wide, float tall, float level, float way, float seed) {
      float column = floor(g.x / wide);
      vec4 c = hash(vec3(column, seed, 3.0));
      float y = way * g.y / tall - run * (0.7 + 0.6 * c.x) * (0.2 / tall) + c.y * 9.0;
      vec4 q = hash(vec3(column, floor(y), seed + 5.0));
      if (q.w > level) return vec3(0.0);
      float along = fract(y) - 0.85, behind = -along / 0.85, steep = tall / wide;
      float across = fract(g.x / wide) - 0.5 - (q.x - 0.5) * 0.35 - 0.1 * sin(g.y * 7.0 / tall + 20.0 * q.y) - 0.03 * sin(g.y * 23.0 / tall);
      float radius = mix(0.13, 0.24, q.z);
      vec2 head = vec2(across, along * steep) / radius;
      if (head.y < 0.0) { // a pear: thinner and longer behind
        head.y *= 0.55;
        head.x *= 1.0 - 0.35 * head.y;
      }
      float inHead = 1.0 - dot(head, head);
      if (inHead > 0.0) return vec3(head * vec2(1.0, way), inHead);
      if (along > 0.0) return vec3(0.0);
      float count = steep * 2.6, place = along * count;
      vec4 left = hash(vec3(column, floor(y) * 31.0 + floor(place), seed + 9.0));
      float small = radius * mix(0.2, 0.55, left.x) * (1.0 - behind);
      vec2 d = vec2(across - (left.y - 0.5) * radius * 0.7, (fract(place) - 0.5 - (left.z - 0.5) * 0.3) / 2.6) / max(small, 0.001);
      return left.w > 0.75 ? vec3(0.0) : vec3(d * vec2(1.0, way), max(0.0, 1.0 - dot(d, d)));
    }

    /** Both ways they can run, one fading into the other with the speed. */
    vec3 running(vec2 g, float level, float seed) {
      vec3 drop = vec3(0.0);
      if (blown < 0.99) drop = runners(g, 0.055, 0.42, level * (1.0 - blown), -1.0, seed);
      if (drop.z > 0.0 || blown < 0.01) return drop;
      if (!isLens) return runners(g, 0.05, 0.4, level * blown, 1.0, seed + 20.0);
      vec2 v = g - vec2(0.0, horizon - 0.5);
      return runners(vec2(atan(v.y, v.x), log(length(v) + 1e-4)), 6.28318 / 52.0, 0.75, level * blown * smoothstep(0.12, 0.3, length(v)), 1.0, seed + 20.0);
    }

    /** 0 just after a wiper went by, 1 once the drops are back. */
    float backSince(vec2 g) {
      float back = 1.0;
      for (int i = 0; i < 2; i++) {
        vec2 rel = vec2(g.x * side, g.y) - wipers[i].xy;
        float turn = atan(rel.y, rel.x) / sweep;
        if (length(rel) > wipers[i].z || turn < 0.0 || turn > 1.0) continue;
        float pass = moving * acos(1.0 - 2.0 * turn) / 6.28318; // on its way there, and back at moving - pass
        back = min(back, smoothstep(0.0, REFILL, period * min(fract(cycle - pass), fract(cycle - moving + pass))));
      }
      return back;
    }

    /** Needles of ice: thin straight streaks that cross, all ways. */
    float crystals(vec2 p) {
      float sum = 0.0;
      for (int i = 0; i < 5; i++) {
        float turn = 0.35 + 1.13 * float(i);
        vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p;
        float streak = noise(q * vec2(1.1, 9.0) + 17.0 * float(i));
        sum = max(sum, streak * streak * (0.55 + 0.6 * noise(q * 0.8 + 5.0)));
      }
      return min(1.0, sum);
    }
  #endif

  uniform float daylight;
  const vec3 LIGHT = vec3(0.3, 0.59, 0.11);

  /** Lines where light and dark meet, then a few flat tones, as with ink and markers. */
  vec3 drawn(vec3 color, vec2 seen) {
    vec2 dot_ = 0.8 / vec2(textureSize(picture, 0));
    // Two spots across the corner of each dot are enough to find a line.
    float a = dot(textureLod(picture, seen - dot_, 0.0).rgb, LIGHT), b = dot(textureLod(picture, seen + vec2(dot_.x, -dot_.y), 0.0).rgb, LIGHT), c = dot(textureLod(picture, seen, 0.0).rgb, LIGHT);
    float edge = length(vec2(a - c, b - c)) / ((a + b + c) / 3.0 + 0.18);
    float light = dot(color, LIGHT);
    float level = light * 7.0;
    float flat_ = (floor(level) + smoothstep(0.2, 0.8, fract(level))) / 7.0;
    color *= mix(1.0, (flat_ + 0.02) / (light + 0.02), drawing.y * smoothstep(0.2, 0.5, daylight)); // steps would draw rings around the lamps at night
    color = mix(vec3(dot(color, LIGHT)), color, 1.0 + 0.6 * drawing.z);
    color = mix(color, color * color * (3.0 - 2.0 * color), drawing.z * smoothstep(0.08, 0.35, light)); // the night stays as it is
    return max(vec3(0.0), color) * (1.0 - drawing.x * smoothstep(0.22, 0.55, edge));
  }

  void main() {
    vec2 ahead = vec2(0.5, horizon); // where the road vanishes: everything streams away from it
    float out_ = length((at - ahead + vec2(0.0, 0.17)) * vec2(1.0, 0.55)); // from the car and the road before it
    // The further from where the road vanishes, the more it is stretched. The car is, too.
    vec2 away = (at - ahead) * 2.0;
    vec2 car = (at - CAR) / CAR_SIZE;
    float pull = lens * dot(away, away * vec2(1.0, 0.4)) + carLens * exp(-dot(car, car));
    vec2 seen = ahead + (at - ahead) * (1.0 - pull);
    vec2 streak = (seen - ahead) * strength * smoothstep(CLEAR, 0.6, out_);

    float blur = 0.0; // level of the picture: each one is half as fine
    #ifdef WET
      vec3 drop = vec3(0.0);
      float white = 0.0, ice = 0.0, wet = 0.0;
      vec3 h = toGlass * vec3(at * 2.0 - 1.0, 1.0);
      vec2 g = h.xy / h.z;
      if (h.z > 0.0 && abs(g.x) < size.x && g.y > size.y && g.y < size.z) {
        float back = isLens ? 1.0 : backSince(g);
        // Fewer in the middle of the lens, where the road is.
        float place = isLens ? mix(0.3, 1.0, smoothstep(0.1, 0.5, length(g))) : 1.0;
        if (water > 0.003) {
          vec2 wide = vec2(2.0 * size.x, size.z - size.y), on = (g - vec2(-size.x, size.y)) / wide, texel = 1.0 / vec2(textureSize(waterMap, 0));
          // Dried water is below zero.
          float l = max(0.0, texture2D(waterMap, on - vec2(1.5 * texel.x, 0)).r), r = max(0.0, texture2D(waterMap, on + vec2(1.5 * texel.x, 0)).r);
          float d = max(0.0, texture2D(waterMap, on - vec2(0, 1.5 * texel.y)).r), u = max(0.0, texture2D(waterMap, on + vec2(0, 1.5 * texel.y)).r);
          float thick = 0.25 * (l + r + d + u);
          wet = smoothstep(0.0003, 0.0018, thick);
          // A round drop falls away twice as fast as one goes from its middle. A thin trail bends the light less.
          drop.xy = -vec2(r - l, u - d) / (6.0 * texel * wide);
          drop.xy *= mix(0.45, 1.0, smoothstep(0.002, 0.006, thick)) / max(1.0, length(drop.xy));
          drop.z = 1.0 - dot(drop.xy, drop.xy);
          blur = (isLens ? FILM_LENS : FILM_GLASS) * water * place * back * (1.0 - wet);
        }
        if (flakes * back > 0.003) {
          float level = flakes * place * back;
          for (int i = 0; i < 3; i++) {
            float wide = i == 0 ? 0.035 : i == 1 ? 0.065 : 0.11;
            vec3 flake = beads(g + float(i) * 0.61, wide, level * (i == 2 ? 0.5 * level : 0.9), 80.0 + 20.0 * float(i), back);
            // Loose clumps, thinner on their edge.
            if (flake.z > 0.0) white = max(white, smoothstep(0.05, 0.75, flake.z * (0.25 + 1.2 * noise(g * 190.0))) * 0.9);
          }
          // Those the air carries away.
          vec3 slide = running(g, level * 0.45 * blown, 140.0);
          white = max(white, smoothstep(0.0, 0.7, slide.z * (0.3 + noise(g * 150.0))) * 0.8);
        }
        if (frost > 0.0) {
          vec2 icy = isLens ? FROST_LENS : FROST_GLASS; // how high, how thick
          float across = g.x / size.x, low = (g.y - size.y) / (size.z - size.y);
          float reach = icy.x * frost * (0.45 + 1.1 * across * across + 0.5 * noise(vec2(g.x * 5.0, 7.0)));
          if (low < reach * 1.6) {
            float needles = crystals(g * 22.0);
            ice = icy.y * smoothstep(0.0, 0.7, (reach * (0.3 + 1.3 * needles) - low) / reach) * (0.35 + 0.65 * smoothstep(0.2, 0.75, needles));
            seen += (needles - 0.5) * 0.05 * ice;
          }
        }
      }
    #endif

    vec4 sum = vec4(0.0);
    if (dot(streak, streak) < 1e-7) sum = smooths && blur == 0.0 ? ApplyFXAA(picture, 1.0 / vec2(textureSize(picture, 0)), seen) : textureLod(picture, seen, blur);
    else {
      // Each pixel starts at its own place along the streak: fine grain instead of copies of the picture.
      float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      for (int i = 0; i < SAMPLES; i++) sum += textureLod(picture, seen - streak * (float(i) + start) / float(SAMPLES), blur);
      sum /= float(SAMPLES);
    }
    if (drawing.x > 0.0) sum.rgb = drawn(sum.rgb, seen); // before the drops: ink would circle them
    #ifdef WET
      if (wet > 0.0) {
        // A drop is a small lens: it holds the whole landscape, upside down, the sky at its foot.
        vec3 held = textureLod(picture, clamp(seen - drop.xy * (0.16 + 0.1 * drop.z), 0.01, 0.99), 2.5).rgb;
        float thick = sqrt(drop.z);
        held *= mix(0.7, 1.05, smoothstep(0.1, 0.8, thick)); // its rim sends less light
        held += glow * 0.45 * smoothstep(0.28, 0.0, length((drop.xy - vec2(-0.32, 0.42)) * vec2(1.0, 1.5))); // and the sky shines on it
        sum.rgb = mix(sum.rgb, held, 0.85 * wet);
      }
      // Ice and snow take the light of the sky, and some of what is behind them.
      sum.rgb = mix(sum.rgb, min(vec3(1.0), glow + 0.3 * sum.rgb), max(white, ice));
    #endif
    gl_FragColor = vec4(sum.rgb, 1.0);
  }
`

const WET_INK = 0.35 // share of the ink while something falls: it would draw every streak of rain
const ice = ({ height, shows }: { height: number; shows: number }) => `vec2(${height.toFixed(3)}, ${shows.toFixed(3)})`

/** The last thing the picture goes through: the speed stretches and streaks its sides, rain and snow stay on the glass. The middle stays sharp. */
export class ScreenPass {
  private readonly size = new Vector2()
  private picture = new FramebufferTexture(1, 1)
  private readonly water: WaterMap
  private readonly source = new Vector2()
  private readonly uniforms = {
    waterMap: { value: null as Texture | null },
    picture: { value: this.picture },
    smooths: { value: false }, drawing: { value: new Vector3() }, daylight: { value: 1 },
    strength: { value: 0 }, lens: { value: 0 }, carLens: { value: 0 }, horizon: { value: 0.5 },
    toGlass: { value: new Matrix3() }, size: { value: new Vector3() }, isLens: { value: true }, glow: { value: new Vector3() },
    wipers: { value: [new Vector3(), new Vector3()] }, sweep: { value: 1 }, side: { value: 1 }, period: { value: 1 }, cycle: { value: 0 }, moving: { value: 1 },
    water: { value: 0 }, flakes: { value: 0 }, frost: { value: 0 }, run: { value: 0 }, blown: { value: 0 }, beat: { value: 0 },
  }
  private readonly dry = this.createQuad(false)
  private readonly wet = this.createQuad(true)

  constructor(
    private readonly renderer: WebGLRenderer,
    /** Whether it softens the edges, too. */
    private readonly smooths: boolean,
    private readonly drawing = drawings.natural,
  ) {
    this.water = new WaterMap(renderer)
    this.uniforms.waterMap.value = this.water.texture
    // Built now rather than at the first drop.
    for (const quad of [this.dry, this.wet]) quad.render(renderer)
  }

  /** `isLast`: nothing is drawn over it. */
  draw({ rush, horizon, isBehindCar, glass, glow, forces, delta }: Shot, weather: ScreenWeather, isLast: boolean): void {
    const isWet = !weather.isClear
    const smooths = this.smooths && isLast
    const inks = this.drawing.ink > 0 && isLast
    if (rush < 0.01 && !isWet && !smooths && !inks) return
    const { uniforms } = this
    const { width, height } = this.copy()
    uniforms.smooths.value = smooths
    this.setDrawing(inks, isWet ? WET_INK : 1)
    if (isWet) this.shrink()
    uniforms.strength.value = rush * cameraSettings.blur.length
    uniforms.lens.value = rush * cameraSettings.lens
    uniforms.carLens.value = isBehindCar ? rush * cameraSettings.carLens : 0
    uniforms.horizon.value = horizon
    uniforms.daylight.value = 0.3 * glow.r + 0.59 * glow.g + 0.11 * glow.b
    if (isWet) {
      const { water, flakes, frost, run, blown, beat, period, cycle, active } = weather
      for (const [name, value] of Object.entries({ water, flakes, frost, run, blown, beat, period, cycle, moving: active })) uniforms[name as 'water'].value = value
      uniforms.isLens.value = !glass
      uniforms.glow.value.set(glow.r, glow.g, glow.b)
      if (glass) {
        uniforms.toGlass.value.copy(glass.toGlass)
        uniforms.size.value.copy(glass.size)
        glass.wipers.forEach((wiper, i) => uniforms.wipers.value[i]!.copy(wiper))
        uniforms.sweep.value = glass.sweep
        uniforms.side.value = glass.side
      } else {
        const aspect = width / height
        uniforms.toGlass.value.set(aspect / 2, 0, 0, 0, 0.5, 0, 0, 0, 1)
        uniforms.size.value.set(aspect / 2 + 0.01, -0.51, 0.51)
      }
      if (weather.water > 0.003) {
        const { wipers, sweep, side } = glass ?? { wipers: [], sweep: 1, side: 1 }
        const source = glass ? null : this.source.set(0, horizon - 0.5)
        this.water.update(weather, { size: uniforms.size.value, wipers, sweep, side, source }, forces, delta)
      }
    }
    ;(isWet ? this.wet : this.dry).render(this.renderer)
  }

  /** Softens the edges of a picture that is finished otherwise, and inks it. */
  smooth(): void {
    if (!this.smooths && !this.drawing.ink) return
    const { uniforms } = this
    this.copy()
    uniforms.smooths.value = this.smooths
    this.setDrawing(true)
    uniforms.strength.value = uniforms.lens.value = uniforms.carLens.value = 0
    this.dry.render(this.renderer)
  }

  /** Once per picture, on the last pass. */
  private setDrawing(isOn: boolean, share = 1): void {
    const { ink, flat, depth } = this.drawing
    this.uniforms.drawing.value.set(ink * share, flat, depth).multiplyScalar(isOn ? 1 : 0)
  }

  /** Takes what is on the canvas. */
  private copy(): Vector2 {
    const size = this.renderer.getDrawingBufferSize(this.size)
    const { width, height } = size
    if (this.picture.image.width !== width || this.picture.image.height !== height) {
      this.picture.dispose()
      this.picture = new FramebufferTexture(width, height)
      this.picture.magFilter = LinearFilter // stretched, or the lines would show steps
      this.picture.minFilter = LinearMipmapLinearFilter
      this.picture.generateMipmaps = true // room for them. Filled below.
      this.uniforms.picture.value = this.picture
    }
    this.renderer.copyFramebufferToTexture(this.picture)
    return size
  }

  /** Makes the smaller pictures that drops hold and that water blurs: three.js does not after a copy. */
  private shrink(): void {
    const { state, properties } = this.renderer
    const gl = this.renderer.getContext()
    state.bindTexture(gl.TEXTURE_2D, (properties.get(this.picture) as { __webglTexture: WebGLTexture }).__webglTexture)
    gl.generateMipmap(gl.TEXTURE_2D)
    state.unbindTexture()
  }

  dispose(): void {
    this.picture.dispose()
    this.water.dispose()
    for (const quad of [this.dry, this.wet]) {
      quad.material.dispose()
      quad.dispose()
    }
  }

  private createQuad(isWet: boolean): FullScreenQuad & { material: ShaderMaterial } {
    return new FullScreenQuad(new ShaderMaterial({
      defines: {
        CLEAR: cameraSettings.blur.clear.toFixed(3),
        REFILL: screenSettings.wipers.refill.toFixed(3),
        FROST_LENS: ice(screenSettings.frost.lens),
        FROST_GLASS: ice(screenSettings.frost.windscreen),
        FILM_LENS: screenSettings.film[0]!.toFixed(3),
        FILM_GLASS: screenSettings.film[1]!.toFixed(3),
        ...(isWet && { WET: '' }),
      },
      uniforms: this.uniforms,
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    })) as FullScreenQuad & { material: ShaderMaterial }
  }
}
