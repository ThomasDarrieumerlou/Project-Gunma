<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import type { GameMode } from '../game/race'
import type { OtherReading } from '../game/others/Convoy'
import { wordIds, words, type WordId } from '../game/others/notes'
import { startSettings } from '../gameSettings'
import ControlSettings from './settings/ControlSettings.vue'
import ImageSettings from './settings/ImageSettings.vue'
import SoundSettings from './settings/SoundSettings.vue'
import WorldSettings from './settings/WorldSettings.vue'

export type PauseAction = 'resume' | 'map' | 'recover' | 'repair' | 'restart' | 'reload' | 'giveUp' | 'relaunch' | 'quit'

const props = defineProps<{ mode: GameMode; title: string; /** With other players. */ isShared: boolean; isHost: boolean; /** In a race that is not over for this player. */ isRacing: boolean; others: OtherReading[]; /** `startSettings` of the game on its way. */ started: string }>()
defineEmits<{ act: [action: PauseAction]; say: [word: WordId]; join: [id: string] }>()

const allTabs = [['game', 'Partie'], ['world', 'Conditions'], ['image', 'Image'], ['sound', 'Son'], ['controls', 'Commandes']] as const
/** The conditions of a shared game are those of the host. */
const tabs = computed(() => allTabs.filter(([id]) => !props.isShared || id !== 'world'))
const tab = ref<(typeof allTabs)[number][0]>('game')
const isContest = computed(() => props.isShared && props.mode === 'race')
const actions = computed(() => [
  { id: 'resume', name: 'Reprendre', note: 'Échap' },
  { id: 'map', name: props.mode === 'free' ? 'Carte et téléportation' : 'Carte', note: 'M' },
  { id: 'recover', name: 'Se replacer sur la route', note: 'R' },
  { id: 'repair', name: 'Réparer la voiture', note: 'X' },
  ...(isContest.value ? [] : [{ id: 'restart', name: props.mode === 'free' ? 'Revenir au départ' : 'Recommencer le chrono', note: 'Entrée' } as const]),
  ...(props.isRacing ? [{ id: 'giveUp', name: 'Abandonner la course', note: '' } as const] : []),
  ...(isContest.value && props.isHost ? [{ id: 'relaunch', name: 'Relancer la course pour tous', note: '' } as const] : []),
  { id: 'quit', name: props.isShared ? 'Retour au salon' : 'Quitter vers la station-service', note: '' },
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
        <h1 id="pause-title">{{ isShared ? 'Menu' : 'Pause' }}</h1>
        <p class="note">{{ title }}</p>
        <p v-if="isShared" class="note">Les autres continuent de rouler.</p>
        <button v-for="[id, name] in tabs" :key="id" type="button" :aria-pressed="tab === id" @click="tab = id">{{ name }}</button>
      </nav>
      <div class="page">
        <ul v-if="tab === 'game'" class="services">
          <li v-for="{ id, name, note } in actions" :key="id">
            <button type="button" :data-pad-first="id === 'resume' || undefined" :data-pad-back="id === 'resume' || undefined" @click="$emit('act', id)">{{ name }}<small>{{ note }}</small></button>
          </li>
          <li v-for="{ id, name } in mode === 'free' ? others : []" :key="id">
            <button type="button" @click="$emit('join', id)">Se téléporter derrière {{ name }}</button>
          </li>
        </ul>
        <div v-if="tab === 'game' && isShared" class="words" role="group" aria-label="Message aux autres joueurs">
          <button v-for="(word, i) in wordIds" :key="word" type="button" @click="$emit('say', word)">{{ words[word] }}<small>{{ i + 1 }}</small></button>
        </div>
        <WorldSettings v-if="tab === 'world'" />
        <ImageSettings v-else-if="tab === 'image'" />
        <SoundSettings v-else-if="tab === 'sound'" />
        <ControlSettings v-else-if="tab === 'controls'" :mode="mode" />
        <template v-if="tab === 'world' || tab === 'image'">
          <p class="note">{{ tab === 'world' ? 'Sauf le fantôme, ces' : 'Ces' }} réglages s'appliquent au lancement d'une partie.</p>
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
.words {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.4rem;
  margin-top: 1rem;
}
.words small {
  float: right;
  color: var(--muted);
}
.page .all {
  margin-top: 0.75rem;
}
</style>
