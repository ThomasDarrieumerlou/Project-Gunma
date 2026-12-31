<script setup lang="ts">
import { computed, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { MapAssets } from '../game/maps'
import type { OtherReading } from '../game/others/Convoy'
import type { Place } from '../game/track'
import { inputState, pad } from '../gamepad'
import { MapView, type DrawFromSky } from '../map/MapView'
import type { Relief } from '../map/relief'
import { iconCategories, iconStyles, listIcons, loadShown, saveShown, type IconCategory, type MapIcon, type Spot } from '../mapIcons'
import { findNearest, matches } from '../worldMap'
import MapGlyph from './map/MapGlyph.vue'
import MapMenuDrawer from './map/MapMenuDrawer.vue'
import SpotCard from './map/SpotCard.vue'
import SpotRow from './map/SpotRow.vue'

/** Kept alive between two openings: only the first one builds the map. */
const props = defineProps<{
  assets: MapAssets
  relief: Relief
  car: { x: number; z: number; heading: number }
  others: OtherReading[]
  /** Draws the game seen from the sky. */
  drawFromSky: DrawFromSky
  canTeleport: boolean
}>()
const emit = defineEmits<{ teleport: [place: Place]; close: [] }>()

const ROAD_REACH = 200 // metres from a car park to its road
const SUGGESTIONS = 7
const PANEL = 408 // pixels
/** Above the map, one press away. In the order of Google Maps: what one looks for the most comes first. */
const CHIPS: IconCategory[] = ['food', 'hotel', 'sight', 'viewpoint', 'bath', 'shrine', 'parking', 'fuel', 'museum', 'shop', 'toilets']

const { data } = props.assets
const icons = listIcons(data, (x, z) => findNearest(data.roads, x, z, ROAD_REACH))
const categories = iconCategories.map((id) => ({ id, count: icons.filter(({ category }) => category === id).length })).filter(({ count }) => count)
const chips = CHIPS.filter((chip) => categories.some(({ id }) => id === chip))

const container = useTemplateRef<HTMLDivElement>('container')
const search = ref('')
const isSearching = ref(false)
const isMenuOpen = ref(false)
const isSatellite = ref(false)
const shown = ref(loadShown())
const chip = ref<IconCategory | null>(null)
const list = shallowRef<MapIcon[] | null>(null)
const spot = shallowRef<Spot | null>(null)
const car = shallowRef(props.car)

const suggestions = computed(() => (isSearching.value && search.value.trim() ? icons.filter((icon) => matches(icon, search.value)).slice(0, SUGGESTIONS) : []))
const hasPanel = computed(() => !!(spot.value || list.value))
const roadPoint = computed(() => (spot.value ? data.roads[spot.value.road]!.points[spot.value.index]! : null))
const coordinates = computed(() => {
  const { lat, lon, metresPerLat, metresPerLon } = data.projection
  return spot.value ? `${(lat - spot.value.z / metresPerLat).toFixed(5)}, ${(lon + spot.value.x / metresPerLon).toFixed(5)}` : ''
})

/** The row of categories, wider than its place on most screens: arrows and wheel move it. */
const SLIDE = 260 // pixels
const chipRow = useTemplateRef<HTMLDivElement>('chipRow')
const more = ref({ left: false, right: false })
function watchChips() {
  const { scrollLeft, clientWidth, scrollWidth } = chipRow.value!
  more.value = { left: scrollLeft > 4, right: scrollLeft + clientWidth < scrollWidth - 4 }
}
const slideChips = (left: number, isSmooth = true) => chipRow.value?.scrollBy({ left, behavior: isSmooth ? 'smooth' : 'instant' })
const chipSize = new ResizeObserver(() => chipRow.value && watchChips())
onMounted(() => chipSize.observe(chipRow.value!))
onBeforeUnmount(() => chipSize.disconnect())

let view: MapView | undefined
const roadOf = ({ road, index }: Place) => data.roads[road]!.names.findLast(({ from }) => from <= index)?.name ?? ''
/** The results alone, else what the player shows and what they picked. */
function refreshIcons() {
  const category = spot.value?.category
  view?.setShown(list.value ? new Set(list.value.map((icon) => icon.category)) : category ? new Set([...shown.value, category]) : shown.value)
}

watch(() => props.others, (others) => view?.setOthers(others))

function select(next: Spot | null) {
  spot.value = next
  isSearching.value = false
  view?.setMargin(hasPanel.value ? PANEL : 0)
  if (next?.category) search.value = next.name
  refreshIcons()
  view?.select(next)
}

function showList(found: MapIcon[], category: IconCategory | null = null) {
  chip.value = category
  list.value = found.length === 1 ? null : found
  if (found.length === 1) return select(found[0]!)
  select(null)
  view?.fit(found)
}

function pickChip(category: IconCategory) {
  if (chip.value === category && list.value) return clear()
  search.value = iconStyles[category].label
  showList(icons.filter((icon) => icon.category === category), category)
}

function submit() {
  if (search.value.trim()) showList(icons.filter((icon) => matches(icon, search.value)))
}

function clear() {
  search.value = ''
  list.value = chip.value = null
  select(null)
}

function setShown(changed: IconCategory[], isShown: boolean) {
  for (const category of changed) {
    if (isShown) shown.value.add(category)
    else shown.value.delete(category)
  }
  saveShown(shown.value)
  refreshIcons()
}

function setSatellite(satellite: boolean) {
  isSatellite.value = satellite
  view?.setSatellite(satellite)
}

onMounted(() => {
  view = new MapView(container.value!, data, icons, props.drawFromSky, (picked) => {
    if (picked) select(picked)
    else if (list.value) select(null)
    else if (spot.value) clear()
    isSearching.value = false
  })
  props.relief.url.then((url) => view?.setRelief(url), () => {}) // it has told the console why
})
/** With a gamepad, the aim in the middle is the mouse. */
const padMap = {
  panBy(x: number, y: number) {
    view?.panBy(x, y)
    container.value?.focus()
  },
  zoomBy: (levels: number) => view?.zoomBy(levels, false),
  pick() {
    view?.pickCentre()
    void nextTick(() => document.querySelector<HTMLElement>('.world-map .panel .main:enabled')?.focus()) // once more goes there
  },
}
onActivated(() => {
  pad.map = padMap
  car.value = props.car
  clear()
  view!.open(props.car)
  container.value!.focus()
})
onDeactivated(() => {
  view?.close()
  pad.map = null
})
onBeforeUnmount(() => {
  pad.map = null
  view?.dispose()
  view = undefined
})
</script>

<template>
  <section class="world-map" :class="{ 'has-panel': hasPanel }" :style="{ '--panel': `${PANEL}px` }" aria-label="Carte" data-pad-scope>
    <div ref="container" class="canvas" tabindex="-1" />
    <div v-if="inputState.device === 'pad'" class="aim" aria-hidden="true" />

    <aside v-if="hasPanel" class="panel">
      <button v-if="spot && list" type="button" class="back" @click="select(null)"><MapGlyph name="back" />Retour aux résultats</button>
      <SpotCard
        v-if="spot"
        :spot="spot"
        :road="spot.category ? roadOf(spot) : ''"
        :arrival="roadPoint!"
        :distance="Math.hypot(spot.x - car.x, spot.z - car.z)"
        :coordinates="coordinates"
        :draw-from-sky="drawFromSky"
        :can-teleport="canTeleport"
        @teleport="emit('teleport', spot)"
        @centre="view?.centre(spot.x, spot.z)"
      />
      <template v-else-if="list">
        <h2>Résultats</h2>
        <SpotRow v-for="(icon, i) in list" :key="i" :spot="icon" :road="roadOf(icon)" @click="select(icon)" />
        <p v-if="!list.length" role="status">Aucun lieu trouvé sur cette map.</p>
      </template>
    </aside>

    <div class="search" :class="{ 'is-open': suggestions.length }" @focusin="isSearching = true">
      <form role="search" @submit.prevent="submit">
        <button type="button" aria-label="Choisir les icônes affichées" title="Icônes affichées" @click="isMenuOpen = true"><MapGlyph name="menu" /></button>
        <input v-model="search" type="text" placeholder="Rechercher sur la carte" aria-label="Rechercher sur la carte" autocomplete="off" />
        <button type="submit" aria-label="Rechercher" title="Rechercher"><MapGlyph name="search" /></button>
        <button v-if="search || hasPanel" type="button" data-pad-back aria-label="Effacer" title="Effacer" @click="clear"><MapGlyph name="close" /></button>
      </form>
      <SpotRow v-for="(icon, i) in suggestions" :key="i" :spot="icon" :road="roadOf(icon)" @click="select(icon)" />
    </div>

    <div ref="chipRow" class="chips" :class="{ 'fades-left': more.left, 'fades-right': more.right }" role="group" aria-label="Chercher par catégorie" @wheel.prevent="slideChips($event.deltaY || $event.deltaX, false)" @scroll.passive="watchChips">
      <button v-for="category in chips" :key="category" type="button" :aria-pressed="chip === category" @click="pickChip(category)">
        <MapGlyph :name="iconStyles[category].symbol" />{{ iconStyles[category].label }}
      </button>
    </div>

    <button v-if="more.left" type="button" class="slide left" tabindex="-1" aria-hidden="true" @click="slideChips(-SLIDE)"><MapGlyph name="back" /></button>
    <button v-if="more.right" type="button" class="slide right" tabindex="-1" aria-hidden="true" @click="slideChips(SLIDE)"><MapGlyph name="back" /></button>

    <button type="button" class="leave" @click="emit('close')"><MapGlyph name="close" />Retour au jeu{{ inputState.device === 'pad' ? '' : ' (M)' }}</button>

    <button type="button" class="layer" :class="{ 'to-plan': isSatellite }" @click="setSatellite(!isSatellite)">
      <span>{{ isSatellite ? 'Plan' : 'Satellite' }}</span>
    </button>

    <div class="controls">
      <button type="button" aria-label="Ma voiture" title="Ma voiture" @click="view?.centre(car.x, car.z)"><MapGlyph name="locate" /></button>
      <div>
        <button type="button" aria-label="Zoomer" title="Zoomer" @click="view?.zoomBy(1)"><MapGlyph name="plus" /></button>
        <button type="button" aria-label="Dézoomer" title="Dézoomer" @click="view?.zoomBy(-1)"><MapGlyph name="minus" /></button>
      </div>
    </div>

    <MapMenuDrawer v-if="isMenuOpen" :categories="categories" :shown="shown" @show="setShown" @close="isMenuOpen = false" />
  </section>
</template>

<style scoped>
.world-map {
  --shadow: 0 1px 2px rgb(60 64 67 / 30%), 0 2px 6px 2px rgb(60 64 67 / 15%);

  position: absolute;
  inset: 0;
  z-index: 10;
  overflow: hidden;
  font: 400 0.94rem/1.4 Roboto, Arial, sans-serif;
  color: #202124;
}
.canvas {
  height: 100%;
  background: #dfe9dd;
  outline: none;
}
button {
  font: inherit;
  color: #5f6368;
  cursor: pointer;
  background: #fff;
  border: 0;
}
button:hover {
  color: #202124;
}
button:focus-visible {
  outline: 2px solid #1a73e8;
  outline-offset: -2px;
}
.panel,
.search,
.chips,
.leave,
.layer,
.controls {
  position: absolute;
  z-index: 1000;
}
.aim {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 900;
  width: 1.6rem;
  height: 1.6rem;
  border: 3px solid #1a73e8;
  border-radius: 50%;
  box-shadow: 0 0 0 2px #fff, inset 0 0 0 2px #fff;
  translate: -50% -50%;
  pointer-events: none;
}
.has-panel .aim {
  left: calc(50% + var(--panel) / 2);
}
.panel {
  inset: 0 auto 0 0;
  box-sizing: border-box;
  width: var(--panel);
  max-width: 100%;
  overflow-y: auto;
  background: #fff;
  box-shadow: 0 0 20px rgb(0 0 0 / 30%);
}
.panel h2,
.panel > p {
  padding: 0 1.1rem;
  margin: 5rem 0 0.5rem;
  font-size: 1.1rem;
  font-weight: 500;
}
.panel > p {
  margin-top: 0;
  font-size: inherit;
  font-weight: 400;
}
.back {
  display: flex;
  gap: 0.6rem;
  align-items: center;
  padding: 0.75rem 1.1rem;
  margin-top: 4.25rem;
  color: #1967d2;
}
.search {
  top: 0.75rem;
  left: 1rem;
  z-index: 1100;
  width: calc(var(--panel) - 2rem);
  overflow: hidden;
  background: #fff;
  border-radius: 1.5rem;
  box-shadow: var(--shadow);
}
.search.is-open {
  padding-bottom: 0.5rem;
}
form {
  display: flex;
  align-items: center;
  height: 3rem;
  padding: 0 0.35rem;
}
form button {
  display: grid;
  padding: 0.6rem;
  border-radius: 50%;
}
input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 0.4rem;
  font: inherit;
  font-size: 1rem;
  color: inherit;
  background: none;
  border: 0;
  outline: none;
}
.search:has(input:focus-visible) {
  box-shadow: 0 0 0 2px #1a73e8, var(--shadow);
}
.chips {
  top: 0.95rem;
  right: 12.5rem;
  left: calc(var(--panel) + 0.25rem);
  display: flex;
  gap: 0.5rem;
  padding: 0.15rem 0.25rem 0.6rem;
  overflow-x: auto;
  scrollbar-width: none;
}
/* None is cut in two: it fades under the arrow. */
.chips {
  --left: 0px;
  --right: 0px;

  mask-image: linear-gradient(90deg, transparent calc(var(--left) / 2), #000 var(--left), #000 calc(100% - var(--right)), transparent calc(100% - var(--right) / 2));
}
.chips.fades-left {
  --left: 5rem;
}
.chips.fades-right {
  --right: 5rem;
}
.slide {
  position: absolute;
  top: 1rem;
  z-index: 1001;
  display: grid;
  place-items: center;
  width: 2.2rem;
  height: 2.2rem;
  border-radius: 50%;
  box-shadow: var(--shadow);
}
.slide svg {
  width: 1.1rem;
}
.slide.left {
  left: calc(var(--panel) - 0.6rem);
}
.slide.right {
  right: 12rem;
  rotate: 180deg;
}
.chips button {
  display: flex;
  flex: none;
  gap: 0.4rem;
  align-items: center;
  height: 2.1rem;
  padding: 0 0.85rem;
  font-size: 0.87rem;
  font-weight: 500;
  color: #3c4043;
  border-radius: 1.1rem;
  box-shadow: var(--shadow);
}
.chips svg {
  width: 1.1rem;
}
.chips button:hover {
  background: #f1f3f4;
}
.chips button[aria-pressed='true'] {
  color: #fff;
  background: #1a73e8;
}
.leave {
  top: 0.95rem;
  right: 1rem;
  display: flex;
  gap: 0.35rem;
  align-items: center;
  height: 2.4rem;
  padding: 0 1rem 0 0.7rem;
  font-weight: 500;
  border-radius: 1.2rem;
  box-shadow: var(--shadow);
}
.layer {
  bottom: 1.5rem;
  left: 1rem;
  width: 5.5rem;
  height: 5.5rem;
  padding: 0;
  overflow: hidden;
  /* A road through the woods, as seen from the sky. */
  background: linear-gradient(115deg, transparent 44%, #9a9da3 44% 54%, transparent 54%), radial-gradient(circle at 25% 30%, #5d7a45 12%, transparent 13%), radial-gradient(circle at 78% 65%, #54703f 16%, transparent 17%), #3f5a35;
  border: 2px solid #fff;
  border-radius: 0.6rem;
  box-shadow: var(--shadow);
}
.layer.to-plan {
  background: linear-gradient(115deg, transparent 42%, #c98a12 42% 44%, #fbd35c 44% 54%, #c98a12 54% 56%, transparent 56%), radial-gradient(circle at 80% 80%, #90daee 25%, transparent 26%), #d5ead8;
}
.layer span {
  position: absolute;
  inset: auto 0 0;
  padding: 0.8rem 0 0.25rem;
  font-size: 0.8rem;
  font-weight: 500;
  color: #fff;
  background: linear-gradient(transparent, rgb(0 0 0 / 65%));
}
.has-panel .layer {
  left: calc(var(--panel) + 1rem);
}
.controls {
  right: 0.75rem;
  bottom: 4rem;
  display: grid;
  gap: 0.6rem;
}
.controls button {
  display: grid;
  place-items: center;
  width: 2.4rem;
  height: 2.4rem;
}
.controls > button,
.controls > div {
  overflow: hidden;
  border-radius: 0.5rem;
  box-shadow: var(--shadow);
}
.controls div button + button {
  border-top: 1px solid #e8eaed;
}
</style>
