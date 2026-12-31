<script setup lang="ts">
import { computed } from 'vue'
import { carSetup } from '../carSetup'
import { defaultVehicle } from '../game/vehicles'
import { performanceOf, type Performance } from '../game/vehicles/performance'
import { isModified, isSame, presets, tyreKinds, type Mechanics, type TyreSpec } from '../game/vehicles/setup'
import { partIds, tune, tunedParts } from '../game/vehicles/tuning'
import { weatherSettings } from '../game/weather/settings'
import { MOST_SETUPS, savedSetups, saveSetup } from '../savedSetups'

/** `before`: the car as it entered the garage. */
const props = defineProps<{ before: Mechanics }>()

const measure = ({ tyres, tuning }: Mechanics) => performanceOf(tune(defaultVehicle, tuning), tyreKinds[tyres], weatherSettings.kinds.rain.grip)
const decimals = (digits: number) => (value: number) => value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
/** `from` and `to`: empty and full bar. The lowest is the best when `from` is above `to`. */
const GAUGES: { key: keyof Performance; name: string; unit: string; from: number; to: number; write: (value: number) => string }[] = [
  { key: 'topSpeed', name: 'Vitesse de pointe', unit: 'km/h', from: 150, to: 330, write: decimals(0) },
  { key: 'sprint', name: '0 à 100 km/h', unit: 's', from: 7, to: 2, write: decimals(1) },
  { key: 'braking', name: 'Freinage depuis 100', unit: 'm', from: 36, to: 20, write: decimals(1) },
  { key: 'dryGrip', name: 'Tenue sur le sec', unit: 'g', from: 0.9, to: 1.6, write: decimals(2) },
  { key: 'wetGrip', name: 'Tenue sous la pluie', unit: 'g', from: 0.7, to: 1.4, write: decimals(2) },
]
const gauges = computed(() => {
  const [old, now] = [measure(props.before), measure(carSetup)]
  return GAUGES.map(({ key, name, unit, from, to, write }) => {
    const share = (value: number) => `${100 * Math.min(1, Math.max(0.02, (value - from) / (to - from)))}%`
    const [was, is] = [write(old[key]), write(now[key])]
    const isBetter = (now[key] - old[key]) * (to - from) > 0
    return { key, name, unit, was, is, wasAt: share(old[key]), isAt: share(now[key]), change: was === is ? 'same' : isBetter ? 'better' : 'worse' }
  })
})

const fit = ({ tyres, tuning }: Mechanics) => Object.assign(carSetup, { tyres, tuning: { ...tuning } })
const isKept = computed(() => [...presets, ...savedSetups].some((setup) => isSame(setup, carSetup)))
const describe = ({ tyres, tuning }: Mechanics) => {
  const changed = partIds.filter((id) => tuning[id] !== 'stock').map((id) => tunedParts[id].choices[tuning[id]]!.name.toLowerCase())
  return [`pneus ${tyreKinds[tyres].name.toLowerCase()}`, ...changed].join(', ')
}

const TRAITS = [['dry', 'Sec'], ['wet', 'Pluie'], ['snow', 'Neige']] as const
/** Compared with the road tyres. */
const change = (tyre: TyreSpec, trait: (typeof TRAITS)[number][0]) => {
  const points = Math.round((tyre[trait] - 1) * 100)
  return points ? `${points > 0 ? '+' : '−'}${Math.abs(points)} %` : '='
}
</script>

<template>
  <dl class="gauges" aria-label="Performances, avant et après">
    <div v-for="{ key, name, unit, was, is, wasAt, isAt, change: way } in gauges" :key="key">
      <dt>{{ name }}</dt>
      <dd :class="way">
        <template v-if="way !== 'same'"><span class="was">{{ was }}</span><span aria-label="devient"> → </span></template>{{ is }} {{ unit }}
      </dd>
      <span class="bar" aria-hidden="true"><i :class="way" :style="{ width: isAt }" /><b :style="{ left: wasAt }" /></span>
    </div>
  </dl>
  <p class="note" role="status">{{ isModified(carSetup) ? 'Voiture modifiée : ses chronos ont leur propre record.' : "Voiture d'origine pour les chronos." }}</p>

  <h2>Réglages tout prêts</h2>
  <div class="choices" role="group" aria-label="Réglages tout prêts">
    <button v-for="preset in presets" :key="preset.name" type="button" :title="preset.note" :aria-pressed="isSame(preset, carSetup)" @click="fit(preset)">{{ preset.name }}</button>
  </div>

  <h2>Mes réglages</h2>
  <ul>
    <li v-for="(setup, i) in savedSetups" :key="setup.name" class="saved">
      <button type="button" :aria-pressed="isSame(setup, carSetup)" @click="fit(setup)"><strong>{{ setup.name }}</strong><small>{{ describe(setup) }}</small></button>
      <button type="button" :aria-label="`Supprimer ${setup.name}`" title="Supprimer" @click="savedSetups.splice(i, 1)">✕</button>
    </li>
    <li>
      <button type="button" :aria-disabled="isKept || savedSetups.length >= MOST_SETUPS" @click="isKept || saveSetup(carSetup)">
        {{ isKept ? 'Ces réglages sont déjà enregistrés' : savedSetups.length >= MOST_SETUPS ? 'Supprimez un réglage pour en enregistrer un autre' : 'Enregistrer les réglages actuels' }}
      </button>
    </li>
  </ul>

  <h2>Pneus</h2>
  <ul>
    <li v-for="(tyre, id) in tyreKinds" :key="id">
      <button type="button" :aria-pressed="carSetup.tyres === id" @click="carSetup.tyres = id">
        <strong>{{ tyre.name }}</strong>
        <small>{{ tyre.note }}</small>
        <span class="traits"><span v-for="[trait, label] in TRAITS" :key="trait">{{ label }} {{ change(tyre, trait) }}</span></span>
      </button>
    </li>
  </ul>

  <template v-for="id in partIds" :key="id">
    <h2>{{ tunedParts[id].name }}</h2>
    <div class="choices" role="group" :aria-label="tunedParts[id].name">
      <button v-for="({ name }, choice) in tunedParts[id].choices" :key="choice" type="button" :aria-pressed="carSetup.tuning[id] === choice" @click="carSetup.tuning[id] = choice">{{ name }}</button>
    </div>
    <p class="note">{{ tunedParts[id].choices[carSetup.tuning[id]]!.note }}</p>
  </template>
</template>

<style scoped>
li button {
  display: grid;
  gap: 0.15rem;
  width: 100%;
}
.traits {
  display: flex;
  gap: 1rem;
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
}
.saved {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.4rem;
}
.gauges {
  position: sticky;
  top: -1.25rem; /* over the padding of the panel */
  z-index: 1;
  display: grid;
  gap: 0.45rem;
  margin: 0 -1.5rem;
  padding: 0.75rem 1.5rem;
  background: #0a0f18;
}
.gauges div {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.15rem;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}
.was {
  color: var(--muted);
}
.bar {
  position: relative;
  grid-column: 1 / -1;
  height: 0.35rem;
  background: #1b2740;
  border-radius: 0.2rem;
}
.bar i {
  display: block;
  height: 100%;
  background: #8d9bb5;
  border-radius: inherit;
  transition: width 0.25s;
}
.bar b {
  position: absolute;
  top: -0.15rem;
  bottom: -0.15rem;
  width: 2px;
  background: #fff;
}
dd.better {
  color: #6fd39a;
}
dd.worse {
  color: #f08b6c;
}
.bar i.better {
  background: #6fd39a;
}
.bar i.worse {
  background: #f08b6c;
}
@media (prefers-reduced-motion: reduce) {
  .bar i {
    transition: none;
  }
}
</style>
