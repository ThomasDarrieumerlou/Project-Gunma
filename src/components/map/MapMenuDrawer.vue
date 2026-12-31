<script setup lang="ts">
import { iconStyles, type IconCategory } from '../../mapIcons'
import MapGlyph from './MapGlyph.vue'

/** What to show on the map. */
defineProps<{ categories: { id: IconCategory; count: number }[]; shown: ReadonlySet<IconCategory> }>()
defineEmits<{ show: [changed: IconCategory[], isShown: boolean]; close: [] }>()
</script>

<template>
  <div class="veil" data-pad-scope @click.self="$emit('close')">
    <nav aria-label="Icônes à afficher">
      <header>
        <h2>Afficher sur la carte</h2>
        <button type="button" data-pad-back aria-label="Fermer le menu" @click="$emit('close')"><MapGlyph name="close" /></button>
      </header>
      <div class="all">
        <button type="button" @click="$emit('show', categories.map(({ id }) => id), true)">Tout afficher</button>
        <button type="button" @click="$emit('show', categories.map(({ id }) => id), false)">Tout masquer</button>
      </div>
      <label v-for="{ id, count } in categories" :key="id">
        <span :style="{ color: iconStyles[id].color }"><MapGlyph :name="iconStyles[id].symbol" /></span>
        {{ iconStyles[id].label }}
        <small>{{ count }}</small>
        <input type="checkbox" :checked="shown.has(id)" @change="$emit('show', [id], ($event.target as HTMLInputElement).checked)" />
      </label>
    </nav>
  </div>
</template>

<style scoped>
.veil {
  position: absolute;
  inset: 0;
  z-index: 1200;
  background: rgb(0 0 0 / 30%);
}
nav {
  box-sizing: border-box;
  width: 20rem;
  height: 100%;
  padding-bottom: 1rem;
  overflow-y: auto;
  background: #fff;
  box-shadow: 0 0 16px rgb(0 0 0 / 30%);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 0.75rem 0.5rem 1.25rem;
}
h2 {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 500;
}
label {
  display: flex;
  gap: 1rem;
  align-items: center;
  padding: 0.55rem 1.25rem;
  cursor: pointer;
}
label:hover {
  background: #f1f3f4;
}
label span {
  display: grid;
}
small {
  margin-left: auto;
  color: #5f6368;
}
input {
  width: 1.1rem;
  height: 1.1rem;
  accent-color: #1a73e8;
}
button {
  display: grid;
  padding: 0.5rem;
  font: inherit;
  color: #5f6368;
  cursor: pointer;
  background: none;
  border: 0;
  border-radius: 1.5rem;
}
.all {
  display: flex;
  gap: 0.25rem;
  padding: 0 0.75rem 0.5rem;
}
.all button {
  color: #1967d2;
}
button:hover {
  background: #f1f3f4;
}
button:focus-visible,
input:focus-visible {
  outline: 2px solid #1a73e8;
}
</style>
