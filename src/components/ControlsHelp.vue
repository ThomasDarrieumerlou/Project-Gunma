<script setup lang="ts">
import { computed } from 'vue'
import type { GameMode } from '../game/race'
import { inputState } from '../gamepad'
import { lobbyView } from '../lobby'
import { LABELS } from '../gamepad/layout'

/** What each key or button does, for the device in hand. */
const props = defineProps<{ mode: GameMode }>()
const isShared = computed(() => !!lobbyView.value)

interface Row {
  action: string
  keys: string[]
  pad: string[]
  only?: GameMode
}

const rows = computed<Row[]>(() => {
  const at = LABELS[inputState.family]
  const all: Row[] = [
    { action: 'conduire', keys: ['↑', '↓', '←', '→', 'ZQSD'], pad: ['Stick gauche', at.rightTrigger, at.leftTrigger] },
    { action: 'frein à main, pour partir en dérive', keys: ['Espace'], pad: [at.down] },
    { action: 'se replacer sur la route', keys: ['R'], pad: [at.left] },
    { action: 'réparer la voiture', keys: ['X'], pad: ['Stick droit enfoncé'] },
    { action: props.mode === 'free' ? 'ouvrir la carte et se téléporter' : 'ouvrir la carte', keys: ['M'], pad: [at.view] },
    { action: 'entrer dans le garage, arrêté dans une station-service', keys: ['E'], pad: [at.right], only: 'free' },
    { action: 'tourner la caméra', keys: ['Souris, clic maintenu'], pad: ['Stick droit'] },
    { action: 'changer de caméra (extérieur, capot, intérieur)', keys: ['C'], pad: [at.up] },
    { action: "avancer d'une heure", keys: ['H'], pad: ['Croix ↑'] },
    { action: 'changer de météo', keys: ['P'], pad: ['Croix ↓'], only: 'free' },
    { action: 'passer au mois suivant', keys: ['J'], pad: ['Croix →'], only: 'free' },
    { action: 'mesures de performance', keys: ['F'], pad: ['Croix ←'] },
    { action: 'changer de radio', keys: ['T'], pad: [at.leftBumper] },
    { action: 'morceau suivant', keys: ['N'], pad: [at.rightBumper] },
    ...(isShared.value ? [{ action: 'envoyer un message aux autres', keys: ['1', '2', '3', '4'], pad: [] }] : []),
    ...(isShared.value && props.mode === 'race' ? [] : [{ action: props.mode === 'free' ? 'revenir au départ' : 'recommencer', keys: ['Entrée'], pad: [] }]),
    { action: 'pause, réglages et quitter', keys: ['Échap'], pad: [at.menu] },
  ]
  return all.filter(({ only, pad }) => (!only || only === props.mode) && (inputState.device !== 'pad' || pad.length))
})
</script>

<template>
  <ul>
    <li v-for="{ action, keys, pad } in rows" :key="action">
      <template v-for="name in inputState.device === 'pad' ? pad : keys" :key="name"><kbd>{{ name }}</kbd>{{ ' ' }}</template>: {{ action }}
    </li>
  </ul>
</template>

<style scoped>
ul {
  margin: 0.75rem 0 0;
  padding: 0;
  list-style: none;
  line-height: 1.9;
}
</style>
