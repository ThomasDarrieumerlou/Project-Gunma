<script setup lang="ts">
import { gameSettings } from '../../gameSettings'
import type { GameMode } from '../../game/race'
import { inputState } from '../../gamepad'
import ControlsHelp from '../ControlsHelp.vue'

defineProps<{ mode: GameMode }>()

const canVibrate = 'vibrationActuator' in Gamepad.prototype // not in Firefox
</script>

<template>
  <p v-if="inputState.isReady && !canVibrate" class="note">Ce navigateur ne fait pas vibrer les manettes : il faut Edge, Chrome ou Brave.</p>
  <div v-else-if="inputState.isReady" class="fields">
    <label>Vibrations de la manette <input v-model="gameSettings.vibration" type="checkbox" /></label>
  </div>
  <p v-if="inputState.isUnknown" class="note">Manette branchée, mais son modèle n'est pas reconnu par le navigateur.</p>
  <ControlsHelp :mode="mode" />
</template>
