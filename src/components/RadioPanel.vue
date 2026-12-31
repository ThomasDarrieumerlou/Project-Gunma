<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { audioSettings } from '../audioSettings'
import { Radio, type RadioState } from '../radio/Radio'
import { stations } from '../radio/stations'

const props = defineProps<{ paused: boolean }>()

const screen = useTemplateRef<HTMLDivElement>('screen')
const state = shallowRef<RadioState>({ station: null, title: '', status: 'paused' })
const areVolumesOpen = ref(false)
let radio: Radio | undefined

/** YouTube shows its videos and has tracks to skip, a live station has neither. */
const hasTracks = computed(() => state.value.station?.source.type === 'youtube')
const detail = computed(() => {
  const { station, title, status } = state.value
  if (!station) return ''
  if (status === 'error') return 'Injoignable. Vérifiez la connexion Internet.'
  return title || (status === 'loading' ? 'Recherche du signal…' : station.genre)
})

const listeners = new AbortController()
onMounted(() => {
  radio = new Radio(stations, screen.value!, (next) => (state.value = next), audioSettings.music)
  radio.setPaused(props.paused)
  radio.tune(audioSettings.station)

  const { signal } = listeners
  window.addEventListener('keydown', onKeydown, { signal })
  // A click in the player takes the keyboard away from the game: give it back.
  window.addEventListener('blur', () => setTimeout(() => screen.value?.contains(document.activeElement) && releaseFocus()), { signal })
})
onBeforeUnmount(() => {
  listeners.abort()
  radio?.dispose()
})

watch(() => props.paused, (paused) => radio?.setPaused(paused))
watch(() => audioSettings.music, (volume) => radio?.setVolume(volume))

function nextStation() {
  radio?.nextStation()
  audioSettings.station = state.value.station?.id ?? null
}

function onKeydown(event: KeyboardEvent) {
  if (props.paused || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
  if (event.code === 'KeyT') nextStation()
  else if (event.code === 'KeyN') radio?.nextTrack()
}

/** A button or a slider that keeps the focus would also receive the driving keys. */
function releaseFocus() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  window.focus()
}
</script>

<template>
  <section class="radio" aria-label="Radio et volumes">
    <div v-if="areVolumesOpen" id="volumes" class="volumes">
      <label>Musique <input v-model.number="audioSettings.music" type="range" min="0" max="1" step="0.05" @change="releaseFocus" /></label>
      <label>Voiture <input v-model.number="audioSettings.effects" type="range" min="0" max="1" step="0.05" @change="releaseFocus" /></label>
    </div>
    <div class="bar">
      <!-- The video is the cover. It stays in sight: YouTube does not allow its sound alone. -->
      <div v-show="hasTracks" ref="screen" class="cover" />
      <div v-show="!hasTracks" class="cover note" :class="{ off: !state.station }" aria-hidden="true">♪</div>
      <p class="station" role="status">
        <strong :title="state.station?.name">{{ state.station?.name ?? 'Radio éteinte' }}</strong>
        <span v-if="detail" :title="detail">{{ detail }}</span>
      </p>
      <button type="button" title="Changer de station (T)" aria-label="Changer de station" @click="(nextStation(), releaseFocus())">T</button>
      <button type="button" title="Morceau suivant (N)" aria-label="Morceau suivant" :disabled="!hasTracks" @click="(radio?.nextTrack(), releaseFocus())">N</button>
      <button
        type="button"
        title="Volumes"
        aria-label="Volumes"
        aria-controls="volumes"
        :aria-expanded="areVolumesOpen"
        @click="((areVolumesOpen = !areVolumesOpen), releaseFocus())"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" /></svg>
      </button>
    </div>
  </section>
</template>

<style scoped>
.radio {
  box-sizing: border-box;
  width: 21rem;
  padding: 0.4rem;
  background: rgb(10 15 24 / 75%);
  border-radius: 0.6rem;
  font-size: 0.75rem;
}
.bar {
  display: flex;
  gap: 0.35rem;
  align-items: center;
}
.cover {
  flex: none;
  width: 5.35rem;
  height: 3rem;
  overflow: hidden;
  background: #000;
  border-radius: 0.35rem;
}
.note {
  display: grid;
  place-items: center;
  width: 3rem;
  color: #111a2b;
  font-size: 1.5rem;
  background: var(--accent);
}
.note.off {
  color: var(--muted);
  background: rgb(255 255 255 / 10%);
}
.station {
  flex: 1;
  min-width: 0;
  margin: 0 0.25rem;
}
.station strong,
.station span {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.station strong {
  font-size: 0.875rem;
}
.station span {
  margin-top: 0.15rem;
  color: var(--muted);
}
button {
  flex: none;
  display: grid;
  place-items: center;
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  color: inherit;
  font: inherit;
  font-weight: 700;
  background: rgb(255 255 255 / 10%);
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}
button:hover:enabled,
button[aria-expanded='true'] {
  background: rgb(255 255 255 / 25%);
}
button:disabled {
  opacity: 0.4;
  cursor: default;
}
svg {
  width: 1rem;
  fill: none;
  stroke: currentcolor;
  stroke-width: 2;
}
.volumes {
  padding: 0.2rem 0.3rem 0.5rem;
}
label {
  display: grid;
  grid-template-columns: 4rem 1fr;
  align-items: center;
}
input {
  width: 100%;
  accent-color: var(--accent);
}
</style>
