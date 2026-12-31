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
/** To the ghost, in seconds: more is late. */
const gap = computed(() => {
  const { ghost, phase } = props.snapshot
  if (!ghost || phase === 'ready') return null
  const text = Math.abs(ghost.gap).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  return { text: `${ghost.gap < 0 ? '−' : '+'}${text} s`, isAhead: ghost.gap < 0 }
})
/** Of a race between players. */
const ranking = computed(() => {
  const { contest } = props.snapshot
  if (!contest) return null
  const rows = contest.standing.map(({ id, name, color, isMe, place, gap, state, isAway }) => ({
    id, name, isMe, place,
    paint: `#${color.toString(16).padStart(6, '0')}`,
    note: state === 'out' ? 'abandon' : isAway ? 'absent' : gap !== null ? `+${gap.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s` : state === 'finished' ? 'arrivé' : '',
  }))
  return { rows, mine: rows.find(({ isMe }) => isMe)?.place ?? null }
})
const countdown = computed(() => {
  const left = props.snapshot.contest?.countdown ?? null
  return left === null || left < -1.2 || props.snapshot.phase === 'finished' ? null : left > 0 ? `${Math.max(1, Math.ceil(left - 0.1))}` : 'Partez !'
})
const others = computed(() => props.snapshot.contest ? [] :
  props.snapshot.others.map(({ id, name, color, isAway, x, z }) => {
    const metres = Math.hypot(x - props.snapshot.x, z - props.snapshot.z)
    const far = metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`
    return { id, name, paint: `#${color.toString(16).padStart(6, '0')}`, where: isAway ? 'absent' : far }
  }),
)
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
      <template v-if="ranking">
        <dt>Place</dt>
        <dd class="road">{{ ranking.mine ?? '–' }} / {{ ranking.rows.length }}</dd>
      </template>
      <template v-else>
        <dt>Record</dt>
        <dd>{{ best === null ? '–' : formatTime(best) }}</dd>
      </template>
      <template v-if="gap">
        <dt>Fantôme</dt>
        <dd :class="gap.isAhead ? 'ahead' : 'behind'">{{ gap.text }}</dd>
      </template>
      <dt>Parcours</dt>
      <dd>{{ progress }} %</dd>
      <dt>Date</dt>
      <dd>{{ date }}</dd>
      <dt>Heure</dt>
      <dd>{{ clock }}</dd>
      <dt>Météo</dt>
      <dd>{{ snapshot.weather }}</dd>
    </dl>

    <ul v-if="others.length" class="others" aria-label="Autres joueurs">
      <li v-for="{ id, name, paint, where } in others" :key="id"><i :style="{ background: paint }" />{{ name }} <span>{{ where }}</span></li>
    </ul>

    <ol v-if="ranking" class="others" aria-label="Classement">
      <li v-for="{ id, name, isMe, place, paint, note } in ranking.rows" :key="id" :class="{ me: isMe }"><span>{{ note }}</span> {{ place ? `${place}.` : '' }} <i :style="{ background: paint }" />{{ name }}</li>
    </ol>
    <ul v-if="snapshot.said.length" class="said" role="status">
      <li v-for="{ id, name, text } in snapshot.said" :key="id"><strong>{{ name ?? 'Vous' }}</strong> {{ text }}</li>
    </ul>
    <p v-if="countdown" class="countdown" role="status">{{ countdown }}</p>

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

    <section v-if="snapshot.contest && snapshot.contest.countdown === null" class="panel" role="status">
      <h1>{{ stage.name }}</h1>
      <p>{{ (stage.length / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) }} km de descente, jusqu'à {{ stage.arrival }}. Le départ est donné quand tout le monde est là.</p>
      <p v-if="snapshot.contest.waiting.length">En attente de {{ snapshot.contest.waiting.join(', ') }}…</p>
    </section>

    <section v-else-if="snapshot.phase === 'ready' && !snapshot.contest" class="panel">
      <h1>{{ stage.name }}</h1>
      <p>{{ (stage.length / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) }} km de descente, jusqu'à {{ stage.arrival }}. Accélérez pour lancer le chrono.</p>
      <ControlsHelp mode="race" />
    </section>

    <section v-else-if="snapshot.phase === 'free' && snapshot.driven < 40" class="panel">
      <h1>{{ stage.name }}, balade libre</h1>
      <p>Toutes les routes de la carte sont ouvertes.</p>
      <ControlsHelp mode="free" />
    </section>

    <section v-else-if="snapshot.phase === 'finished' && !snapshot.contest" class="panel" role="status">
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
.times .ahead {
  color: #7ee0a0;
}
.times .behind {
  color: var(--accent);
}
.times .road {
  font-size: 1.35rem;
  font-weight: 700;
}
.others {
  position: absolute;
  top: 1.5rem;
  right: 1.5rem;
  display: grid;
  gap: 0.35rem;
  margin: 0;
  padding: 0;
  list-style: none;
  text-align: right;
}
.others i {
  display: inline-block;
  width: 0.7rem;
  height: 0.7rem;
  margin-right: 0.45rem;
  border: 1px solid #fff;
  border-radius: 50%;
}
.others span {
  color: var(--muted);
}
.others .me {
  font-weight: 700;
}
.said {
  position: absolute;
  top: 9.5rem;
  right: 1.5rem;
  display: grid;
  gap: 0.35rem;
  justify-items: end;
  margin: 0;
  padding: 0;
  list-style: none;
}
.said li {
  padding: 0.35rem 0.75rem;
  background: rgb(10 15 24 / 82%);
  border-radius: 0.5rem;
}
.countdown {
  position: absolute;
  top: 18%;
  left: 50%;
  margin: 0;
  font-size: 6rem;
  font-weight: 800;
  line-height: 1;
  translate: -50% 0;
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
