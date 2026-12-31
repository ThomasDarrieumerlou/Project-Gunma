<script setup lang="ts">
import { iconStyles, type MapIcon } from '../../mapIcons'
import MapGlyph from './MapGlyph.vue'

defineProps<{ spot: MapIcon; road: string }>()
</script>

<template>
  <button type="button" class="row">
    <span class="badge" :style="{ background: iconStyles[spot.category].color }"><MapGlyph :name="iconStyles[spot.category].symbol" /></span>
    <span class="text">
      <strong>{{ spot.name }}</strong>
      <small>{{ [spot.localName, iconStyles[spot.category].single, road].filter((part) => part && part !== spot.name).join(' · ') }}</small>
    </span>
  </button>
</template>

<style scoped>
.row {
  display: flex;
  gap: 0.9rem;
  align-items: center;
  width: 100%;
  padding: 0.6rem 1.1rem;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
}
.row:hover,
.row:focus-visible {
  background: #f1f3f4;
  outline: none;
}
.badge {
  display: grid;
  flex: none;
  place-items: center;
  width: 2rem;
  height: 2rem;
  color: #fff;
  border-radius: 50%;
}
.text {
  min-width: 0;
}
strong,
small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
strong {
  font-weight: 500;
}
small {
  font-size: 0.8rem;
  color: #5f6368;
}
</style>
