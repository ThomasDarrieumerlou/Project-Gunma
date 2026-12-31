<script setup lang="ts">
import { gameSettings } from '../../gameSettings'
import { plantLevels } from '../../game/scenery/plants/plantSettings'
import { drawings } from '../../game/view/drawing'
import { qualities } from '../../game/view/quality'
</script>

<template>
  <div class="fields">
    <label>
      Qualité de l'image
      <select v-model="gameSettings.quality">
        <option v-for="({ name }, id) in qualities" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
    <label>
      Style du dessin
      <select v-model="gameSettings.drawing">
        <option v-for="({ name }, id) in drawings" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
    <label>
      Végétation
      <select v-model="gameSettings.plants">
        <option v-for="({ name }, id) in plantLevels" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
  </div>
</template>
