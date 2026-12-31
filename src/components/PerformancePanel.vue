<script setup lang="ts">
import { computed } from 'vue'
import type { MeterReading } from '../game/view/Meter'

const props = defineProps<{ reading: MeterReading }>()

const ms = (value: number) => `${value.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ms`
const rows = computed(() => {
  const { framesPerSecond, physics, scene, drawing, graphics, calls, triangles } = props.reading
  return [
    ['Images par seconde', Math.round(framesPerSecond)],
    ['Physique', ms(physics)],
    ['Reste du jeu', ms(scene)],
    ["Ordres d'affichage", ms(drawing)],
    ['Carte graphique', graphics === null ? 'non mesurée' : ms(graphics)],
    ['Objets dessinés', calls.toLocaleString('fr-FR')],
    ['Triangles', triangles.toLocaleString('fr-FR')],
  ]
})
</script>

<template>
  <dl class="performance">
    <template v-for="[label, value] in rows" :key="label">
      <dt>{{ label }}</dt>
      <dd>{{ value }}</dd>
    </template>
  </dl>
</template>

<style scoped>
.performance {
  position: absolute;
  top: 1.5rem;
  right: 1.5rem;
  display: grid;
  grid-template-columns: auto auto;
  gap: 0.15rem 1rem;
  margin: 0;
  padding: 0.6rem 0.9rem;
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
  background: rgb(10 15 24 / 72%);
  border-radius: 0.4rem;
  pointer-events: none;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
  text-align: right;
}
</style>
