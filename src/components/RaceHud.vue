<script setup lang="ts">
import { computed } from 'vue'
import { formatTime } from '../formatTime'
import type { RaceSnapshot } from '../game/Game'
import type { StageInfo } from '../game/maps'
import type { StrainReading } from '../game/strain'
import { seasonOf, seasons } from '../game/weather/seasons'
import { nameOfWind } from '../game/weather/wind'
import { inputState } from '../gamepad'
import { LABELS } from '../gamepad/layout'
import ControlsHelp from './ControlsHelp.vue'

const props = defineProps<{
  snapshot: RaceSnapshot
  stage: StageInfo
  best: number | null
  isRecord: boolean
}>()

const speed = computed(() => Math.round(props.snapshot.speedKmh))
const driven = computed(() => (props.snapshot.driven / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
const gear = computed(() => ({ '-1': 'R', 0: 'N' })[props.snapshot.gear] ?? props.snapshot.gear)
const clock = computed(() => {
  const minutes = Math.floor(props.snapshot.hour * 60)
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':')
})
const date = computed(() => {
  const day = new Date(props.snapshot.date)
  return `${day.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, ${seasons[seasonOf(day)].name}`
})
const altitude = computed(() => {
  const { height, temperature } = props.snapshot
  return `${Math.round(height).toLocaleString('fr-FR')} m, ${(Math.round(temperature) || 0).toLocaleString('fr-FR')} °C`
})
const wind = computed(() => {
  const { speedKmh, from } = props.snapshot.wind
  return speedKmh < 2 ? 'calme' : `${Math.round(speedKmh)} km/h, ${nameOfWind(from)}`
})
const HOT = 0.03 // share lost from which the numbers change colour
const strain = computed(() => {
  const { strain } = props.snapshot
  if (!strain) return null
  const row = (name: string, { degrees, wear, loss }: StrainReading['tyres']) => ({ name, degrees: Math.round(degrees / 5) * 5, wear: Math.floor(wear * 100), isWeak: loss > HOT })
  return [row('Pneus', strain.tyres), row('Freins', strain.brakes)]
})
const progress = computed(() => Math.floor(props.snapshot.progress * 100))
</script>

<template>
  <div class="hud">
    <dl v-if="snapshot.phase === 'free'" class="times">
      <dt>Route</dt>
      <dd class="road">{{ snapshot.roadName }}</dd>
      <dt>Trajet</dt>
      <dd>{{ driven }} km</dd>
      <dt>Date</dt>
      <dd>{{ date }}</dd>
      <dt>Heure</dt>
      <dd>{{ clock }}</dd>
      <dt>Météo</dt>
      <dd>{{ snapshot.weather }}</dd>
      <dt>Altitude</dt>
      <dd>{{ altitude }}</dd>
      <dt>Vent</dt>
      <dd>{{ wind }}</dd>
    </dl>
    <dl v-else class="times">
      <dt>Temps</dt>
      <dd class="current">{{ formatTime(snapshot.time) }}</dd>
      <dt>Record</dt>
      <dd>{{ best === null ? '–' : formatTime(best) }}</dd>
      <dt>Parcours</dt>
      <dd>{{ progress }} %</dd>
      <dt>Date</dt>
      <dd>{{ date }}</dd>
      <dt>Heure</dt>
      <dd>{{ clock }}</dd>
      <dt>Météo</dt>
      <dd>{{ snapshot.weather }}</dd>
    </dl>

    <dl v-if="strain" class="strain">
      <template v-for="{ name, degrees, wear, isWeak } in strain" :key="name">
        <dt>{{ name }}</dt>
        <dd :class="{ weak: isWeak }">{{ degrees }} °C</dd>
        <dd>usure {{ wear }} %</dd>
      </template>
    </dl>

    <p class="speed" :class="{ drifting: snapshot.drifting }">
      <strong>{{ speed }}</strong> km/h
      <small>Rapport {{ gear }} · {{ Math.round(snapshot.rpm / 100) * 100 }} tr/min</small>
    </p>

    <section v-if="snapshot.phase === 'ready'" class="panel">
      <h1>{{ stage.name }}</h1>
      <p>{{ (stage.length / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) }} km de descente, jusqu'à {{ stage.arrival }}. Accélérez pour lancer le chrono.</p>
      <ControlsHelp mode="race" />
    </section>

    <section v-else-if="snapshot.phase === 'free' && snapshot.driven < 40" class="panel">
      <h1>{{ stage.name }}, balade libre</h1>
      <p>Toutes les routes de la carte sont ouvertes.</p>
      <ControlsHelp mode="free" />
    </section>

    <section v-else-if="snapshot.phase === 'finished'" class="panel" role="status">
      <h1>{{ formatTime(snapshot.time) }}</h1>
      <p>{{ isRecord ? 'Nouveau record.' : `Arrivée à ${stage.arrival}.` }}</p>
      <p v-if="inputState.device === 'pad'"><kbd>{{ LABELS[inputState.family].menu }}</kbd> pour recommencer ou quitter</p>
      <p v-else><kbd>Entrée</kbd> pour recommencer, <kbd>Échap</kbd> pour quitter</p>
    </section>
  </div>
</template>

<style scoped>
.hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 0 3px #000, 0 0 8px rgb(0 0 0 / 70%); /* readable on a bright sky */
}
.times {
  position: absolute;
  top: 1.5rem;
  left: 1.5rem;
  display: grid;
  grid-template-columns: auto auto;
  gap: 0.25rem 1rem;
  align-items: baseline;
  margin: 0;
}
.times dt {
  color: var(--muted);
}
.times dd {
  margin: 0;
}
.times .current {
  font-size: 1.75rem;
  font-weight: 700;
}
.times .road {
  font-size: 1.35rem;
  font-weight: 700;
}
.speed {
  position: absolute;
  right: 1.5rem;
  bottom: 1.5rem;
  margin: 0;
}
.strain {
  position: absolute;
  right: 1.5rem;
  bottom: 8rem;
  display: grid;
  grid-template-columns: repeat(3, auto);
  gap: 0.1rem 0.75rem;
  margin: 0;
  font-size: 0.875rem;
  text-align: right;
}
.strain dt {
  color: var(--muted);
}
.strain dd {
  margin: 0;
}
.strain .weak {
  color: var(--accent);
}
.speed strong {
  font-size: 4rem;
  line-height: 1;
}
.speed small {
  display: block;
  color: var(--muted);
  text-align: right;
}
.speed.drifting strong {
  color: var(--accent);
}
.panel {
  position: absolute;
  top: 16%;
  left: 50%;
  translate: -50% 0;
  padding: 1.25rem 1.75rem;
  background: rgb(10 15 24 / 82%);
  border-radius: 0.5rem;
}
.panel h1 {
  margin: 0 0 0.5rem;
  font-size: 2rem;
}
.panel p {
  margin: 0.25rem 0;
}
:deep(kbd) {
  padding: 0.1rem 0.4rem;
  font: inherit;
  font-size: 0.85em;
  border: 1px solid var(--muted);
  border-radius: 0.25rem;
}
</style>
