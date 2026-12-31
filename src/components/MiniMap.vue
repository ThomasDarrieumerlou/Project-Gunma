<script setup lang="ts">
import { computed } from 'vue'
import type { RoadData } from '../game/track'

const props = defineProps<{ roads: RoadData['points'][]; x: number; z: number; /** Other cars. */ others: { x: number; z: number; /** Blue without one. */ color?: number }[] }>()

/** Metres shown around the car. */
const RADIUS = 300
/** Roads are cut in pieces of this many metres, to draw only those in sight. */
const PIECE = 100

const pieces = computed(() =>
  props.roads.flatMap((points) =>
    Array.from({ length: Math.ceil((points.length - 1) / PIECE) }, (_, i) => {
      const part = points.slice(i * PIECE, (i + 1) * PIECE + 1) // shares its last point with the next one
      const [x, , z] = part[part.length >> 1]!
      return { x, z, path: part.map(([px, , pz]) => `${px},${pz}`).join(' ') }
    }),
  ),
)
const visible = computed(() => {
  const { x: carX, z: carZ } = props // once: Vue watches every reading
  return pieces.value.filter(({ x, z }) => Math.hypot(x - carX, z - carZ) < RADIUS + PIECE)
})
const view = computed(() => `${props.x - RADIUS} ${props.z - RADIUS} ${2 * RADIUS} ${2 * RADIUS}`)
</script>

<template>
  <svg class="map" :viewBox="view" role="img" aria-label="Position sur le parcours">
    <polyline v-for="{ path } in visible" :key="path" :points="path" />
    <circle v-for="(other, i) in others" :key="i" class="other" :style="other.color === undefined ? undefined : { fill: `#${other.color.toString(16).padStart(6, '0')}`, stroke: '#fff' }" :cx="other.x" :cy="other.z" r="11" />
    <circle :cx="x" :cy="z" r="13" />
  </svg>
</template>

<style scoped>
.map {
  filter: drop-shadow(0 0 2px #000);
  clip-path: circle();
  width: 13rem;
  height: 13rem;
  pointer-events: none;
}
polyline {
  fill: none;
  stroke: #e8edf5;
  stroke-width: 8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
circle {
  fill: var(--accent);
}
.other {
  fill: #7fb4ff;
  stroke: #0a0f18;
  stroke-width: 3;
}
</style>
