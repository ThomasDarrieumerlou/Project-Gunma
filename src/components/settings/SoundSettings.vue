<script setup lang="ts">
import { audioSettings } from '../../audioSettings'

const levels = [0, 0.15, 0.3, 0.5, 0.7, 0.85, 1]
const volumes = [['effects', 'Voiture et ambiance'], ['music', 'Radio']] as const
</script>

<template>
  <template v-for="[key, name] in volumes" :key="key">
    <h2>{{ name }}, {{ Math.round(audioSettings[key] * 100) }} %</h2>
    <!-- Steps rather than a slider alone: a gamepad can press them. -->
    <div class="choices" role="group" :aria-label="name">
      <button v-for="level in levels" :key="level" type="button" :aria-pressed="audioSettings[key] === level" @click="audioSettings[key] = level">{{ level ? `${Math.round(level * 100)} %` : 'Muet' }}</button>
    </div>
  </template>
</template>
