<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import GameView from './components/GameView.vue'
import HomeMenu from './components/home/HomeMenu.vue'
import './components/side-panel.css'
import type { Rules } from './net/card'
import { departure } from './lobby'
import { loadMapList, type Course, type MapInfo } from './game/maps'
import type { GameMode } from './game/race'

const maps = shallowRef<MapInfo[]>([])
const current = shallowRef<{ course: Course; mode: GameMode; /** With others. */ rules?: Rules } | null>(null)
/** To find the same one on the satnav after a game. */
const last = shallowRef<Course | null>(null)
/** Another number: the same game, from its start. */
const round = ref(0)
function play(course: Course, mode: GameMode) {
  current.value = { course, mode }
  last.value = course
}
watch(departure, (rules) => {
  const courses = maps.value.flatMap((map) => map.stages.map((stage): Course => ({ map, stage })))
  const course = courses.find(({ stage }) => stage.id === rules?.stage)
  if (rules && course) current.value = { course, mode: rules.mode, rules }
  round.value++ // the host may have changed the game while the player was still in the last one
})
const error = shallowRef<string | null>(null)

const credits = computed(() => {
  const all = (current.value ? [current.value.course.map] : maps.value).flatMap((map) => map.credits)
  return [...new Map(all.map((credit) => [credit.url, credit])).values()]
})

onMounted(async () => {
  try {
    maps.value = await loadMapList(new AbortController().signal)
  } catch (cause) {
    console.error(cause)
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
})
</script>

<template>
  <main>
    <p v-if="error" class="message" role="alert">Les maps n'ont pas pu être chargées : {{ error }}</p>
    <GameView v-else-if="current" :key="round" :course="current.course" :mode="current.mode" :rules="current.rules" @quit="current = null" @reload="round++" />
    <HomeMenu v-else-if="maps.length" :maps="maps" :last="last" @select="play" />
    <footer v-if="credits.length">
      Données modifiées :
      <template v-for="(credit, i) in credits" :key="credit.url">
        <template v-if="i"> · </template>
        <a :href="credit.url" target="_blank" rel="noopener">{{ credit.label }}</a>
      </template>
    </footer>
  </main>
</template>

<style>
:root {
  --accent: #ffb03b;
  --muted: #a9b6ca;
  color: #f2f5fa;
  background: #111a2b;
  font-family: system-ui, sans-serif;
}
body {
  margin: 0;
  overflow: hidden;
}
/* With a gamepad, what holds the focus is the only cursor. */
html[data-input='pad'] :focus:not([tabindex='-1']) {
  outline: 3px solid var(--accent) !important;
  outline-offset: 2px;
}
html[data-input='pad'] {
  cursor: none;
}
</style>

<style scoped>
main {
  position: relative;
  height: 100dvh;
}
.message {
  margin: 0;
  padding-top: 45vh;
  text-align: center;
}
footer {
  position: absolute;
  bottom: 0.5rem;
  left: 1.5rem;
  color: var(--muted);
  font-size: 0.75rem;
  text-shadow: 0 0 3px #000;
}
footer a {
  color: inherit;
}
</style>
