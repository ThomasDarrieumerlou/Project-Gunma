<script setup lang="ts">
import { gameSettings } from '../../gameSettings'
import type { GameMode } from '../../game/race'
import { inputState } from '../../gamepad'
import ControlsHelp from '../ControlsHelp.vue'

defineProps<{ mode: GameMode }>()
</script>

<template>
  <div v-if="inputState.isReady" class="fields">
    <label>Vibrations de la manette <input v-model="gameSettings.vibration" type="checkbox" /></label>
  </div>
  <p v-if="inputState.isUnknown" class="note">Manette branchée, mais son modèle n'est pas reconnu par le navigateur.</p>
  <ControlsHelp :mode="mode" />
</template>
