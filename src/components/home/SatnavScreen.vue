<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import type { MapInfo } from '../../game/maps'
import type { Rect } from '../../home/HomeScene'

/** The screen of the satnav, laid over the one of the car. Every size follows its height. */
const props = defineProps<{ maps: MapInfo[]; rect: Rect; picked: MapInfo }>()
defineEmits<{ pick: [map: MapInfo] }>()

const shown = ref(props.picked)
const kilometres = (metres: number) => Math.round(metres / 1000).toLocaleString('fr-FR')
const drawing = computed(() => {
  const lines = shown.value.outline
  const [xs, zs] = [0, 1].map((axis) => lines.flatMap((line) => line.map((point) => point[axis]!))) as [number[], number[]]
  const [left, top] = [Math.min(...xs), Math.min(...zs)]
  const [width, height] = [Math.max(...xs) - left, Math.max(...zs) - top]
  const edge = 0.06 * Math.max(width, height)
  return {
    box: `${left - edge} ${top - edge} ${width + 2 * edge} ${height + 2 * edge}`,
    paths: lines.map((line) => `M${line.map((point) => point.join(' ')).join('L')}`),
  }
})

const list = useTemplateRef<HTMLElement>('list')
onMounted(() => list.value?.querySelector<HTMLElement>('[data-pad-first]')?.focus({ preventScroll: true }))
</script>

<template>
  <section class="satnav" aria-label="GPS, choix de la zone" :style="{ left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, fontSize: `${rect.height / 22}px` }">
    <header><span>Où va-t-on ?</span><span aria-hidden="true">GPS ▮▮▮</span></header>
    <div ref="list" class="list">
      <button v-for="map in maps" :key="map.id" type="button" :data-pad-first="map.id === picked.id || undefined" @click="$emit('pick', map)" @focus="shown = map" @pointerenter="shown = map">
        <strong>{{ map.name }}</strong>
        <span>{{ map.road }}</span>
        <span>{{ kilometres(map.totalLength) }} km de routes</span>
      </button>
    </div>
    <svg :viewBox="drawing.box" aria-hidden="true">
      <path v-for="(path, i) in drawing.paths" :key="i" :d="path" :class="{ main: i === 0 }" />
    </svg>
  </section>
</template>

<style scoped>
.satnav {
  box-sizing: border-box;
  position: absolute;
  display: grid;
  grid-template: auto 1fr / 46% 1fr;
  gap: 0.6em 0.9em;
  padding: 0.7em 0.9em 0.9em;
  overflow: hidden;
  color: #dff3f0;
  background: #0d1a22;
  animation: wake 0.35s ease-out;
}
@keyframes wake {
  from {
    opacity: 0;
  }
}
header {
  display: flex;
  grid-column: 1 / -1;
  justify-content: space-between;
  padding-bottom: 0.4em;
  font-weight: 600;
  border-bottom: 1px solid #2f8f8a;
}
.list {
  display: grid;
  gap: 0.6em;
  align-content: start;
  min-height: 0;
  overflow-y: auto;
}
button {
  display: grid;
  gap: 0.15em;
  padding: 0.7em 0.9em;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  background: #16303a;
  border: 0.12em solid transparent;
  border-radius: 0.4em;
}
button:hover,
button:focus-visible {
  background: #1d4550;
  border-color: var(--accent);
  outline: none;
}
strong {
  font-size: 1.25em;
}
button span {
  color: #9cc4c0;
}
svg {
  width: 100%;
  height: 100%;
  min-height: 0;
}
path {
  fill: none;
  stroke: #2f8f8a;
  stroke-width: 3px;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
path.main {
  stroke: var(--accent);
  stroke-width: 4px;
}
</style>
