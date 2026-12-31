<script setup lang="ts">
import { carSetup } from '../../carSetup'
import { finishes, paints } from '../../game/vehicles/setup'

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`
const read = (event: Event) => Number.parseInt((event.target as HTMLInputElement).value.slice(1), 16)
</script>

<template>
  <h2>Carrosserie</h2>
  <div class="swatches" role="group" aria-label="Couleur de la carrosserie">
    <button v-for="{ name: label, color } in paints" :key="color" type="button" class="swatch" :style="{ background: css(color) }" :title="label" :aria-label="label" :aria-pressed="carSetup.paint === color" @click="carSetup.paint = color" />
    <input type="color" title="Autre couleur" aria-label="Autre couleur de carrosserie" :value="css(carSetup.paint)" @input="carSetup.paint = read($event)" />
  </div>
  <div class="choices" role="group" aria-label="Finition">
    <button v-for="({ name: label }, id) in finishes" :key="id" type="button" :aria-pressed="carSetup.finish === id" @click="carSetup.finish = id">{{ label }}</button>
  </div>
  <h2>Bas de caisse</h2>
  <div class="swatches" role="group" aria-label="Couleur du bas de caisse">
    <button type="button" class="same" :aria-pressed="carSetup.lower === null" @click="carSetup.lower = null">Même couleur</button>
    <button v-for="{ name: label, color } in paints" :key="color" type="button" class="swatch" :style="{ background: css(color) }" :title="label" :aria-label="label" :aria-pressed="carSetup.lower === color" @click="carSetup.lower = color" />
    <input type="color" title="Autre couleur" aria-label="Autre couleur de bas de caisse" :value="css(carSetup.lower ?? carSetup.paint)" @input="carSetup.lower = read($event)" />
  </div>
</template>
