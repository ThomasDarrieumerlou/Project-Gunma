<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue'
import type { DrawFromSky } from '../../map/MapView'
import { iconStyles, type Spot } from '../../mapIcons'
import MapGlyph from './MapGlyph.vue'

const props = defineProps<{
  spot: Spot
  road: string
  /** Where the car arrives. */
  arrival: readonly [x: number, height: number, z: number]
  /** Metres from the car, as the crow flies. */
  distance: number
  /** Latitude and longitude. */
  coordinates: string
  drawFromSky: DrawFromSky
  canTeleport: boolean
}>()
defineEmits<{ teleport: []; centre: [] }>()

const REACH = 90 // metres around the spot on its picture
const SIZE = 512 // pixels

const picture = useTemplateRef<HTMLCanvasElement>('picture')
const metres = (value: number) => (value < 1000 ? `${Math.round(value)} m` : `${(value / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`)

function draw() {
  const [x, , z] = props.arrival // the road is in the picture, even when the place is far from it
  props.drawFromSky(picture.value!.getContext('2d')!, { left: x - REACH, right: x + REACH, top: z - REACH, bottom: z + REACH }, SIZE)
}
onMounted(draw)
watch(() => props.spot, draw)
</script>

<template>
  <article>
    <canvas ref="picture" :width="SIZE" :height="SIZE" role="img" :aria-label="`${spot.name} vu du ciel`" />
    <header>
      <h2>{{ spot.name || 'Route' }}</h2>
      <p v-if="spot.localName">{{ spot.localName }}</p>
      <p>{{ spot.category ? iconStyles[spot.category].single : 'Point sur la route' }}</p>
    </header>
    <div class="actions">
      <button type="button" class="main" :disabled="!canTeleport" @click="$emit('teleport')">
        <span><MapGlyph name="directions" /></span>Y aller
      </button>
      <button type="button" @click="$emit('centre')">
        <span><MapGlyph name="locate" /></span>Centrer
      </button>
    </div>
    <p v-if="!canTeleport" class="note">Pour s'y téléporter, lancer une Balade libre.</p>
    <ul>
      <li v-if="spot.detail"><MapGlyph name="info" />{{ spot.detail }}</li>
      <li v-if="road"><MapGlyph name="road" />{{ road }}</li>
      <li><MapGlyph name="car" />À {{ metres(distance) }} de votre voiture</li>
      <li><MapGlyph name="peak" />{{ Math.round(arrival[1]) }} m d'altitude</li>
      <li><MapGlyph name="coordinates" />{{ coordinates }}</li>
    </ul>
  </article>
</template>

<style scoped>
canvas {
  display: block;
  width: 100%;
  height: 15rem;
  object-fit: cover;
  background: #dfe5dc;
}
header {
  padding: 1rem 1.5rem;
}
h2 {
  margin: 0 0 0.25rem;
  font-size: 1.4rem;
  font-weight: 400;
}
p {
  margin: 0;
  color: #5f6368;
}
.actions {
  display: flex;
  gap: 1.5rem;
  justify-content: center;
  padding: 0.75rem 1.5rem;
  border: solid #e8eaed;
  border-width: 1px 0;
}
.actions button {
  display: grid;
  gap: 0.35rem;
  justify-items: center;
  min-width: 4.5rem;
  padding: 0;
  font: inherit;
  font-size: 0.8rem;
  color: #1967d2;
  cursor: pointer;
  background: none;
  border: 0;
}
.actions span {
  display: grid;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  background: #d2e3fc;
  border-radius: 50%;
}
.actions .main span {
  color: #fff;
  background: #1a73e8;
}
.actions button:hover span {
  filter: brightness(0.93);
}
.actions button:focus-visible {
  outline: 2px solid #1a73e8;
  outline-offset: 3px;
}
.actions button:disabled {
  color: #80868b;
  cursor: default;
}
.actions button:disabled span {
  background: #bdc1c6;
}
.note {
  padding: 0.75rem 1.5rem 0;
  font-size: 0.85rem;
  text-align: center;
}
ul {
  padding: 0.5rem 0;
  margin: 0;
  list-style: none;
}
li {
  display: flex;
  gap: 1.25rem;
  align-items: center;
  padding: 0.7rem 1.5rem;
}
li svg {
  flex: none;
  color: #1a73e8;
}
</style>
