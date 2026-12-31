<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { audioSettings } from '../../audioSettings'
import { readBest } from '../../bestTimes'
import { carSetup } from '../../carSetup'
import { formatTime } from '../../formatTime'
import type { Course, MapInfo } from '../../game/maps'
import type { GameMode } from '../../game/race'
import { isModified, type Mechanics } from '../../game/vehicles/setup'
import { drawings } from '../../game/view/drawing'
import { qualities } from '../../game/view/quality'
import { inputState } from '../../gamepad'
import { LABELS } from '../../gamepad/layout'
import { gameSettings, raceWeather } from '../../gameSettings'
import { HomeScene, type HomeState } from '../../home/HomeScene'
import { HomeSounds } from '../../home/HomeSounds'
import { garageRooms, isRoom, parents, type SpotId } from '../../home/views'
import GarageSettings from '../GarageSettings.vue'
import ControlSettings from '../settings/ControlSettings.vue'
import ImageSettings from '../settings/ImageSettings.vue'
import PaintSettings from '../settings/PaintSettings.vue'
import SoundSettings from '../settings/SoundSettings.vue'
import WorldSettings from '../settings/WorldSettings.vue'
import { invitation, leaveLobby, lobbyView } from '../../lobby'
import LobbyPanel from './LobbyPanel.vue'
import SatnavScreen from './SatnavScreen.vue'

const props = defineProps<{ maps: MapInfo[]; last: Course | null }>()
const emit = defineEmits<{ select: [course: Course, mode: GameMode] }>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const layer = useTemplateRef<HTMLElement>('layer')
const state = shallowRef<HomeState>({ view: 'station', isMoving: true, spots: [], screen: null })
const courses = props.maps.flatMap((map) => map.stages.map((stage): Course => ({ map, stage })))
const course = shallowRef(props.last ?? courses[0]!)
const isLeaving = ref(false)
const invited = ref<string | null>(null)
const error = ref<string | null>(null)
const room = computed(() => (!state.value.isMoving && isRoom(state.value.view) ? state.value.view : null))
/** The car as it was, for the gauges. */
const before: Mechanics = { tyres: carSetup.tyres, tuning: { ...carSetup.tuning } }

let scene: HomeScene | undefined
const sounds = new HomeSounds(audioSettings.effects)

const kilometres = (metres: number) => (metres / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })
const best = computed(() => readBest(course.value.stage.id, raceWeather(gameSettings.weather), gameSettings.strain, isModified(carSetup)))
const labels = computed<Record<SpotId, { name: string; note: string }>>(() => ({
  car: { name: 'Prendre la route', note: 'Zone et mode de jeu' },
  garage: { name: 'Garage', note: 'Voiture, réglages, commandes' },
  shop: { name: 'Boutique', note: lobbyView.value ? `Salon ${lobbyView.value.code}, ${lobbyView.value.players.length} joueur${lobbyView.value.players.length > 1 ? 's' : ''}` : 'Jouer avec des amis' },
  race: { name: 'Chrono', note: `${kilometres(course.value.stage.length)} km, record ${best.value === null ? 'à établir' : formatTime(best.value)}${isModified(carSetup) ? ', voiture modifiée' : ''}` },
  free: { name: 'Balade libre', note: `${kilometres(course.value.map.totalLength)} km de routes, sans chrono` },
  ...garageRooms,
}))
const title = computed(() => ({ station: 'Project Gunma', gps: '', seat: course.value.stage.name, garage: 'Garage', shop: 'Boutique' })[state.value.view as 'station'] ?? '')

async function press(id: SpotId) {
  if (id === 'race' || id === 'free') return start(id)
  await scene?.go(id === 'car' ? 'gps' : id)
}
function pickCourse(picked: Course) {
  sounds.pick()
  course.value = picked
  void scene?.go('seat')
}
async function start(mode: GameMode) {
  sounds.pick()
  isLeaving.value = true
  void leaveLobby() // a game alone
  await scene?.leave()
  emit('select', course.value, mode)
}
const back = () => scene?.back()

/** Any press before the end of a move makes it shorter. */
function onPress() {
  sounds.start()
  if (state.value.isMoving) scene?.hurry()
}
function onKeydown(event: KeyboardEvent) {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
  onPress()
  if (event.key !== 'Escape') return
  event.preventDefault()
  back()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pointerdown', onPress)
  try {
    const isStill = matchMedia('(prefers-reduced-motion: reduce)').matches
    scene = new HomeScene(canvas.value!, { quality: qualities[gameSettings.quality], drawing: drawings[gameSettings.drawing], setup: { ...carSetup } }, sounds, (next) => (state.value = next), isStill)
  } catch (cause) {
    console.error(cause)
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pointerdown', onPress)
  scene?.dispose()
  sounds.dispose()
})
watch(carSetup, (setup) => scene?.dress({ ...setup }))
watch(() => audioSettings.effects, (volume) => sounds.setVolume(volume))
// Back from a game with others: to the room they share.
let isBack = !!lobbyView.value
watch(() => state.value.isMoving, (isMoving) => {
  if (isMoving || !isBack) return
  isBack = false
  if (state.value.view === 'station') void scene?.go('shop')
})
// An invitation leads straight to the shop, from wherever the player is.
watch([() => state.value.isMoving, invitation], () => {
  if (state.value.isMoving || !invitation.value) return
  if (state.value.view !== 'shop') return void (state.value.view === 'station' ? scene?.go('shop') : scene?.back())
  invited.value = invitation.value
  invitation.value = null
})
// The keyboard and the gamepad go on from the first thing of the new place.
watch(() => state.value.isMoving, async (isMoving) => {
  if (isMoving) return
  await nextTick()
  if (!layer.value?.contains(document.activeElement)) layer.value?.querySelector<HTMLElement>('[data-pad-first]')?.focus({ preventScroll: true })
})
</script>

<template>
  <div class="home">
    <canvas ref="canvas" aria-hidden="true" />
    <p v-if="error" class="error" role="alert">La station n'a pas pu s'afficher : {{ error }}</p>
    <div v-if="!isLeaving" ref="layer" class="layer">
      <h1 v-if="title && !state.isMoving" :key="title" :class="{ brand: state.view === 'station' }">{{ title }}</h1>
      <p v-if="state.view === 'seat' && !state.isMoving" class="hint">Sur le siège passager : le chronomètre ou la carte.</p>

      <button
        v-for="({ id, rect }, i) in state.spots"
        :key="id"
        type="button"
        class="spot"
        :class="id"
        :data-pad-first="i === 0 || undefined"
        :style="{ left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` }"
        @click="press(id)"
      >
        <span><strong>{{ labels[id].name }}</strong><small>{{ labels[id].note }}</small></span>
      </button>

      <SatnavScreen v-if="state.screen" :courses="courses" :rect="state.screen" :picked="course" @pick="pickCourse" />

      <section v-if="room" class="side-panel" role="dialog" :aria-label="garageRooms[room].name" data-pad-scope>
        <header>
          <h1>{{ garageRooms[room].name }}</h1>
          <button type="button" data-pad-back data-pad-first @click="back">Retour <kbd>{{ inputState.device === 'pad' ? LABELS[inputState.family].right : 'Échap' }}</kbd></button>
        </header>
        <PaintSettings v-if="room === 'paint'" />
        <GarageSettings v-else-if="room === 'tune'" :before="before" />
        <WorldSettings v-else-if="room === 'world'" />
        <template v-else-if="room === 'image'">
          <ImageSettings />
          <p class="note">Visible dès la prochaine partie.</p>
        </template>
        <SoundSettings v-else-if="room === 'sound'" />
        <ControlSettings v-else mode="free" />
      </section>

      <section v-if="state.view === 'shop' && !state.isMoving" class="side-panel" role="dialog" aria-label="Salon" data-pad-scope>
        <header>
          <h1>Salon</h1>
          <button type="button" data-pad-back data-pad-first @click="back">Retour <kbd>{{ inputState.device === 'pad' ? LABELS[inputState.family].right : 'Échap' }}</kbd></button>
        </header>
        <LobbyPanel :key="invited ?? ''" :courses="courses" :picked="course" :invited="invited" />
      </section>

      <button v-if="parents[state.view] && !room && state.view !== 'shop' && !state.isMoving" type="button" class="back" data-pad-back @click="back">
        Retour <kbd>{{ inputState.device === 'pad' ? LABELS[inputState.family].right : 'Échap' }}</kbd>
      </button>
    </div>
    <div class="curtain" :class="{ closed: isLeaving }" />
  </div>
</template>

<style scoped>
.home,
.layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.error {
  position: absolute;
  inset: 40% 0 auto;
  text-align: center;
}
h1 {
  position: absolute;
  top: 1.5rem;
  left: 2rem;
  margin: 0;
  font-size: 1.6rem;
  text-shadow: 0 0 4px #000, 0 0 14px rgb(0 0 0 / 70%);
  pointer-events: none;
  animation: appear 0.4s ease-out;
}
.side-panel h1 {
  position: static;
  text-shadow: none;
}
h1.brand {
  font-size: clamp(2.2rem, 5vw, 4rem);
  font-style: italic;
  font-weight: 900;
  letter-spacing: -0.02em;
}
.hint {
  position: absolute;
  top: 3.6rem;
  left: 2rem;
  margin: 0;
  text-shadow: 0 0 4px #000;
}
@keyframes appear {
  from {
    opacity: 0;
  }
}
/* As large as the thing it stands for. Only its label is drawn. */
.spot {
  position: absolute;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: none;
  border: 2px solid transparent;
  border-radius: 0.75rem;
  outline: none;
  animation: appear 0.4s ease-out;
}
.spot span {
  position: absolute;
  bottom: 0.4rem;
  left: 50%;
  display: grid;
  gap: 0.1rem;
  width: max-content;
  max-width: 17rem;
  padding: 0.5rem 0.9rem;
  text-align: center;
  background: rgb(10 15 24 / 78%);
  border-bottom: 3px solid var(--muted);
  border-radius: 0.4rem;
  translate: -50% 0;
  transition: translate 0.15s, border-color 0.15s;
}
.spot.garage span {
  top: 0.4rem;
  bottom: auto;
}
.spot.shop span {
  bottom: calc(100% + 0.4rem);
}
/* The car stands before the doors. */
.spot.car {
  z-index: 1;
}
/* Small things: the label goes under, not over. */
.spot:is(.race, .free, .paint, .world, .controls, .image, .sound) span {
  top: calc(100% + 0.4rem);
  bottom: auto;
}
.spot strong {
  font-size: 1.15rem;
}
.spot small {
  color: var(--muted);
}
.spot:hover,
.spot:focus-visible {
  z-index: 1;
  border-color: rgb(255 176 59 / 65%);
}
.spot:hover span,
.spot:focus-visible span {
  border-color: var(--accent);
  translate: -50% -0.25rem;
}
.back {
  position: absolute;
  bottom: 2.5rem;
  left: 2rem;
  padding: 0.6rem 1rem;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: rgb(10 15 24 / 82%);
  border: 1px solid var(--muted);
  border-radius: 0.4rem;
}
.back:hover,
.back:focus-visible {
  border-color: var(--accent);
  outline: none;
}
.back kbd {
  margin-left: 0.4rem;
  padding: 0.1rem 0.4rem;
  font: inherit;
  font-size: 0.85em;
  border: 1px solid var(--muted);
  border-radius: 0.25rem;
}
.curtain {
  position: absolute;
  inset: 0;
  background: #05080e;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.6s ease-in 0.45s;
}
.curtain.closed {
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  h1,
  .spot,
  .satnav {
    animation: none;
  }
}
</style>
