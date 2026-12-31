<script setup lang="ts">
import { gameSettings } from '../../gameSettings'
import { strainLevels } from '../../game/strain'
import { weatherSettings } from '../../game/weather/settings'

const months = Array.from({ length: 12 }, (_, i) => new Date(2026, i).toLocaleDateString('fr-FR', { month: 'long' }))
</script>

<template>
  <div class="fields">
    <label>
      Météo
      <select v-model="gameSettings.weather">
        <option value="changing">Selon la saison</option>
        <option v-for="({ name }, id) in weatherSettings.kinds" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
    <label>
      Date
      <select v-model="gameSettings.month">
        <option :value="0">Aujourd'hui</option>
        <option v-for="(name, i) in months" :key="name" :value="i + 1">{{ name }}</option>
      </select>
    </label>
    <label>
      Usure et chauffe
      <select v-model="gameSettings.strain">
        <option v-for="({ name }, id) in strainLevels" :key="id" :value="id">{{ name }}</option>
      </select>
    </label>
    <label>Fantôme du meilleur chrono <input v-model="gameSettings.ghost" type="checkbox" /></label>
  </div>
  <p v-if="gameSettings.weather === 'changing'" class="note">En chrono, la route reste sèche.</p>
</template>
