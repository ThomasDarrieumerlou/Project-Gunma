<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch, watchEffect } from 'vue'
import { useGame } from '../composables/useGame'
import type { Course } from '../game/maps'
import type { GameMode } from '../game/race'
import type { OtherReading } from '../game/others/Convoy'
import type { Place } from '../game/track'
import type { Rules } from '../net/card'
import type { WordId } from '../game/others/notes'
import { launch, lobbyView } from '../lobby'
import { startSettings } from '../gameSettings'
import { pad } from '../gamepad'
import { Relief } from '../map/relief'
import { inputState } from '../gamepad'
import { LABELS } from '../gamepad/layout'
import GarageMenu from './GarageMenu.vue'
import MiniMap from './MiniMap.vue'
import PauseMenu, { type PauseAction } from './PauseMenu.vue'
import PerformancePanel from './PerformancePanel.vue'
import RaceHud from './RaceHud.vue'
import RaceBoard from './RaceBoard.vue'
import RadioPanel from './RadioPanel.vue'

const loadWorldMap = () => import('./WorldMap.vue')
const WorldMap = defineAsyncComponent(loadWorldMap)

const props = defineProps<{ course: Course; mode: GameMode; /** Of a game with others. */ rules?: Rules }>()
const emit = defineEmits<{ quit: []; reload: [] }>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const { snapshot, roads, assets, best, isRecord, error, setPaused, setMenu, readOthers, giveUp, say, joinOther, teleport, drawFromSky, enterGarage, leaveGarage, serve, restart, recover, repair } = useGame(canvas, props.course, props.mode, props.rules)
const started = startSettings()

// Made ready while the player drives, so that the map opens at once.
const relief = shallowRef<Relief | null>(null)
watch(assets, (loaded) => {
  if (!loaded) return
  relief.value = new Relief(loaded)
  void loadWorldMap()
})
onBeforeUnmount(() => relief.value?.dispose())

const isMapOpen = ref(false)
/** Of the station where the car is worked on. */
const garageName = ref<string | null>(null)
function openGarage() {
  const name = snapshot.value?.station
  if (name && enterGarage()) garageName.value = name
}
function closeGarage() {
  garageName.value = null
  leaveGarage()
}
const isPaused = ref(false)
function pause(on: boolean) {
  isPaused.value = on
  if (props.rules) setMenu(on)
  else setPaused(on)
}
function act(action: PauseAction) {
  if (action === 'quit') return emit('quit')
  if (action === 'reload') return emit('reload')
  pause(false)
  if (action === 'giveUp') giveUp()
  if (action === 'relaunch') launch()
  if (action === 'map') showMap(true)
  if (action === 'restart') restart()
  if (action === 'recover') recover()
  if (action === 'repair') repair()
}
function speak(word: WordId) {
  pause(false)
  say(word)
}
function join(id: string) {
  pause(false)
  joinOther(id)
}
/** The board of a race between players. */
const isArrived = computed(() => !!snapshot.value?.contest && snapshot.value.phase === 'finished')
function showMap(open: boolean) {
  isMapOpen.value = open
  setPaused(open)
}
// The game waits behind the map, the others do not.
const others = shallowRef<OtherReading[]>([])
watch(isMapOpen, (isOpen, _, onCleanup) => {
  if (!isOpen || !props.rules) return
  const timer = setInterval(() => (others.value = readOthers()), 250)
  onCleanup(() => clearInterval(timer))
})
watchEffect(() => (pad.mode = assets.value && !isMapOpen.value && !garageName.value && !isPaused.value && !isArrived.value ? 'drive' : 'menu'))
onBeforeUnmount(() => (pad.mode = 'menu'))
function goTo(place: Place) {
  teleport(place)
  showMap(false)
}

function onKeydown(event: KeyboardEvent) {
  if (!snapshot.value) return event.key === 'Escape' ? emit('quit') : undefined // still loading
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
  const isTyping = event.target instanceof HTMLInputElement
  if (garageName.value) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopImmediatePropagation()
    return closeGarage()
  }
  if (event.key === 'Escape' && !isMapOpen.value) {
    event.preventDefault()
    return pause(!isPaused.value)
  }
  if (isPaused.value) return
  if (event.code === 'KeyE' && !isTyping && !isMapOpen.value) return openGarage()
  // The letter itself, not its place on the keyboard: M moves between AZERTY and QWERTY.
  const isToggle = event.key.toLowerCase() === 'm' && !isTyping
  if (!isToggle && !(event.key === 'Escape' && isMapOpen.value)) return
  event.preventDefault()
  event.stopImmediatePropagation()
  showMap(!isMapOpen.value)
}
onMounted(() => window.addEventListener('keydown', onKeydown, { capture: true }))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown, { capture: true }))
</script>

<template>
  <canvas ref="canvas" />
  <p v-if="error" class="message" role="alert">
    La map n'a pas pu démarrer : {{ error }}
    <button type="button" @click="emit('quit')">Retour à la station</button>
  </p>
  <p v-else-if="!snapshot" class="message" role="status">
    <strong>{{ course.stage.name }}</strong>
    {{ mode === 'free' ? 'Balade libre' : rules ? 'Course' : 'Chrono' }}, on prend la route…
  </p>
  <template v-else>
    <div class="tunnel" :style="{ opacity: snapshot.shade }" />
    <RaceHud v-if="!garageName && !isPaused" :snapshot="snapshot" :stage="course.stage" :best="best" :is-record="isRecord" />
    <p v-if="snapshot.station && !isMapOpen && !isPaused" class="station" role="status">
      <kbd>{{ inputState.device === 'pad' ? LABELS[inputState.family].right : 'E' }}</kbd> Entrer dans le garage
      <small>{{ snapshot.station }}</small>
    </p>
    <GarageMenu v-if="garageName && snapshot.garage" :name="garageName" :reading="snapshot.garage" @serve="serve" @close="closeGarage" />
    <PerformancePanel v-if="snapshot.meter && !garageName" :reading="snapshot.meter" />
    <PauseMenu v-if="isPaused" :mode="mode" :is-shared="!!rules" :is-host="!!lobbyView?.isHost" :is-racing="!!snapshot.contest && snapshot.phase === 'racing'" :others="snapshot.others" :title="`${course.stage.name}, ${mode === 'free' ? 'balade libre' : rules ? 'course' : 'chrono'}`" :started="started" @act="act" @say="speak" @join="join" />
    <RaceBoard v-else-if="isArrived && !isMapOpen" :contest="snapshot.contest!" :arrival="course.stage.arrival" @quit="emit('quit')" />
    <div class="corner">
      <MiniMap v-if="!garageName" :roads="roads" :x="snapshot.x" :z="snapshot.z" :others="[...(snapshot.ghost ? [snapshot.ghost] : []), ...snapshot.others]" />
      <RadioPanel :paused="isMapOpen || isPaused" />
    </div>
    <KeepAlive>
      <WorldMap
        v-if="isMapOpen && assets && relief"
        :assets="assets"
        :relief="relief"
        :car="snapshot"
        :others="others"
        :draw-from-sky="drawFromSky"
        :can-teleport="mode === 'free'"
        @teleport="goTo"
        @close="showMap(false)"
      />
    </KeepAlive>
  </template>
</template>

<style scoped>
canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.corner {
  position: absolute;
  bottom: 2.25rem; /* above the credits */
  left: 1.5rem;
  display: grid;
  gap: 0.75rem;
}
.tunnel {
  transition: opacity 0.1s linear;
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse 75% 80% at center, transparent 45%, #000);
  pointer-events: none;
}
.station {
  position: absolute;
  bottom: 22%;
  left: 50%;
  translate: -50% 0;
  margin: 0;
  padding: 0.75rem 1.25rem;
  font-size: 1.15rem;
  background: rgb(10 15 24 / 82%);
  border-radius: 0.5rem;
}
.station small {
  display: block;
  color: var(--muted);
  text-align: center;
}
.station kbd {
  padding: 0.1rem 0.45rem;
  font: inherit;
  border: 1px solid var(--accent);
  border-radius: 0.25rem;
}
.message {
  position: absolute;
  inset: 45% 0 auto;
  margin: 0;
  text-align: center;
}
.message strong {
  display: block;
  margin-bottom: 0.4rem;
  font-size: 1.8rem;
}
</style>
