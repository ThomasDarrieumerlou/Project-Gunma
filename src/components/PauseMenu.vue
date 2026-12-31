<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import type { GameMode } from '../game/race'
import { startSettings } from '../gameSettings'
import ControlSettings from './settings/ControlSettings.vue'
import ImageSettings from './settings/ImageSettings.vue'
import SoundSettings from './settings/SoundSettings.vue'
import WorldSettings from './settings/WorldSettings.vue'

export type PauseAction = 'resume' | 'map' | 'recover' | 'repair' | 'restart' | 'reload' | 'quit'

const props = defineProps<{ mode: GameMode; title: string; /** `startSettings` of the game on its way. */ started: string }>()
defineEmits<{ act: [action: PauseAction] }>()

const tabs = [['game', 'Partie'], ['world', 'Conditions'], ['image', 'Image'], ['sound', 'Son'], ['controls', 'Commandes']] as const
const tab = ref<(typeof tabs)[number][0]>('game')
const actions = computed(() => [
  { id: 'resume', name: 'Reprendre', note: 'Échap' },
  { id: 'map', name: props.mode === 'free' ? 'Carte et téléportation' : 'Carte', note: 'M' },
  { id: 'recover', name: 'Se replacer sur la route', note: 'R' },
  { id: 'repair', name: 'Réparer la voiture', note: 'X' },
  { id: 'restart', name: props.mode === 'free' ? 'Revenir au départ' : 'Recommencer le chrono', note: 'Entrée' },
  { id: 'quit', name: 'Quitter vers la station-service', note: '' },
] as const)
/** Read once, when a game starts. */
const isChanged = computed(() => startSettings() !== props.started)

const panel = useTemplateRef<HTMLElement>('panel')
onMounted(() => panel.value?.querySelector<HTMLElement>('[data-pad-first]')?.focus())
</script>

<template>
  <div class="veil">
    <section ref="panel" class="side-panel pause" role="dialog" aria-modal="true" aria-labelledby="pause-title" data-pad-scope>
      <nav aria-label="Catégories">
        <h1 id="pause-title">Pause</h1>
        <p class="note">{{ title }}</p>
        <button v-for="[id, name] in tabs" :key="id" type="button" :aria-pressed="tab === id" @click="tab = id">{{ name }}</button>
      </nav>
      <div class="page">
        <ul v-if="tab === 'game'" class="services">
          <li v-for="{ id, name, note } in actions" :key="id">
            <button type="button" :data-pad-first="id === 'resume' || undefined" :data-pad-back="id === 'resume' || undefined" @click="$emit('act', id)">{{ name }}<small>{{ note }}</small></button>
          </li>
        </ul>
        <WorldSettings v-else-if="tab === 'world'" />
        <ImageSettings v-else-if="tab === 'image'" />
        <SoundSettings v-else-if="tab === 'sound'" />
        <ControlSettings v-else :mode="mode" />
        <template v-if="tab === 'world' || tab === 'image'">
          <p class="note">Ces réglages s'appliquent au lancement d'une partie.</p>
          <button v-if="isChanged" type="button" class="all" @click="$emit('act', 'reload')">Relancer la partie avec ces réglages</button>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.veil {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: grid;
  place-items: center;
  background: rgb(5 8 14 / 55%);
}
.side-panel.pause {
  position: static;
  display: grid;
  grid-template-columns: 12rem 1fr;
  gap: 1.75rem;
  width: min(50rem, 94vw);
  height: min(34rem, 88vh);
  padding: 1.5rem 1.75rem;
  overflow: hidden;
  background: rgb(10 15 24 / 92%);
  border-radius: 0.75rem;
}
nav {
  display: grid;
  gap: 0.4rem;
  align-content: start;
}
nav .note {
  margin: 0 0 0.75rem;
}
.page {
  min-height: 0;
  padding: 0.25rem;
  overflow-y: auto;
}
.page > ul {
  margin-top: 0.4rem;
}
.page .all {
  margin-top: 0.75rem;
}
</style>
