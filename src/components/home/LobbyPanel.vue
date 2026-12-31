<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Course } from '../../game/maps'
import { lightingSettings } from '../../game/lighting/settings'
import { strainLevels } from '../../game/strain'
import { weatherSettings } from '../../game/weather/settings'
import { gameSettings } from '../../gameSettings'
import { catchUp, createLobby, invitationTo, isConnecting, joinLobby, launch, leaveLobby, lobbyView, playerName, refusal, setReady, setRules } from '../../lobby'
import { LONGEST_NAME, type Look, type Rules } from '../../net/card'
import { CODE_LENGTH, readCode } from '../../net/code'
import type { Notice } from '../../net/Lobby'

const props = defineProps<{ courses: Course[]; picked: Course; /** Of the invitation that opened the game. */ invited: string | null }>()

const NOTICES: Record<Notice, string> = {
  full: 'Ce salon est complet : quatre joueurs au plus.',
  blocked: "Un joueur a été trouvé, mais l'un des deux réseaux bloque la connexion directe. Essayez depuis un autre réseau.",
  relays: 'Un relais public ne répond pas, les autres sont essayés.',
  nobody: "Personne ne répond avec ce code. Vérifiez-le, et que l'hôte est toujours dans son salon.",
  outdated: "Une autre version du jeu est en face. Rechargez la page des deux côtés.",
}
const MONTHS = ["Aujourd'hui", ...Array.from({ length: 12 }, (_, i) => new Date(2026, i).toLocaleDateString('fr-FR', { month: 'long' }))]

const typed = ref(props.invited ?? '')
const code = computed(() => readCode(typed.value))
const copied = ref(false)
const me = computed(() => lobbyView.value?.players.find(({ isMe }) => isMe))
/** Some are on the road. */
const isRace = computed(() => lobbyView.value?.rules?.mode === 'race')
const isOn = computed(() => !!lobbyView.value?.players.some(({ isDriving, isDone }) => isDriving && !(isRace.value && isDone)))
const MODES = { free: 'Balade libre', race: 'Course' } as const
const outing = computed(() => (isRace.value ? 'la course' : 'la balade'))
const status = computed(() => {
  const view = lobbyView.value
  if (!view) return refusal.value ? NOTICES[refusal.value] : ''
  if (view.notice) return NOTICES[view.notice]
  if (!view.isOpen) return 'Recherche du salon…'
  if (view.players.length === 1) return "En attente de vos amis. Laissez cette page ouverte."
  if (isOn.value) return isRace.value ? (view.isGathering ? 'La course va partir.' : 'Une course est en cours. Dites-vous prêt pour la suivante.') : 'Une balade est en cours.'
  const waited = view.players.filter(({ isReady, isHost }) => !isReady && !isHost).length
  if (waited) return `${waited} joueur${waited > 1 ? 's' : ''} à attendre.`
  return view.isHost ? 'Tout le monde est prêt.' : `Tout le monde est prêt. L'hôte peut lancer ${outing.value}.`
})
/** Against the clock, the weather does not change. */
const CHANGING = computed(() => (isRace.value ? 'Temps sec' : 'Selon la saison'))
const conditions = computed(() => {
  const rules = lobbyView.value?.rules
  if (!rules) return []
  return [
    ['Parcours', props.courses.find(({ stage }) => stage.id === rules.stage)?.stage.name ?? rules.stage],
    ['Mode', MODES[rules.mode]],
    ['Météo', rules.weather === 'changing' ? CHANGING.value : weatherSettings.kinds[rules.weather].name],
    ['Date', MONTHS[rules.month]],
    ['Heure', `${rules.hour} h`],
    ['Usure et chauffe', strainLevels[rules.strain].name],
  ]
})

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`
const swatch = ({ paint, lower }: Look) => `linear-gradient(${css(paint)} 62%, ${css(lower ?? paint)} 62%)`

function create() {
  const { weather, month, strain } = gameSettings
  void createLobby({ stage: props.picked.stage.id, mode: 'free', weather, month, strain, hour: lightingSettings.time.start })
}
const join = () => code.value && void joinLobby(code.value)
const change = (part: Partial<Rules>) => lobbyView.value?.rules && setRules({ ...lobbyView.value.rules, ...part })
const valueOf = (event: Event) => (event.target as HTMLSelectElement).value
async function copy() {
  if (!lobbyView.value) return
  await navigator.clipboard.writeText(invitationTo(lobbyView.value.code)).then(() => (copied.value = true), () => (copied.value = false))
  setTimeout(() => (copied.value = false), 2500)
}
</script>

<template>
  <template v-if="!lobbyView">
    <div class="fields">
      <label>Pseudo <input v-model="playerName" type="text" :maxlength="LONGEST_NAME" autocomplete="off" spellcheck="false" /></label>
    </div>
    <h2>Inviter des amis</h2>
    <button type="button" class="all" :disabled="isConnecting" @click="create">Créer un salon</button>
    <p class="note">Vous aurez un code à leur envoyer. Quatre joueurs au plus.</p>
    <h2>Rejoindre un ami</h2>
    <form class="join" @submit.prevent="join">
      <input v-model="typed" class="code" type="text" aria-label="Code du salon" :placeholder="'–'.repeat(CODE_LENGTH)" :maxlength="CODE_LENGTH + 2" autocomplete="off" autocapitalize="characters" spellcheck="false" />
      <button :disabled="!code || isConnecting">Rejoindre</button>
    </form>
    <p class="note" role="status">{{ status }}</p>
    <p class="note">Les joueurs sont reliés directement : dans un salon, chacun peut connaître l'adresse IP des autres.</p>
  </template>

  <template v-else>
    <div class="join room">
      <strong class="code" :aria-label="`Code ${[...lobbyView.code].join(' ')}`">{{ lobbyView.code }}</strong>
      <button type="button" @click="copy">{{ copied ? 'Lien copié' : "Copier l'invitation" }}</button>
    </div>
    <p class="note" role="status">{{ status }}</p>

    <template v-if="lobbyView.isOpen">
      <h2>Joueurs</h2>
      <ul>
        <li v-for="{ id, name, look, isReady, isHost, isMe, isDriving, isDone, isAway, delay } in lobbyView.players" :key="id" class="player" :class="{ away: isAway }">
          <span class="paint" :style="{ background: swatch(look) }" aria-hidden="true" />
          <span><strong>{{ name }}</strong><small>{{ [isMe && 'vous', isHost && 'hôte', isAway ? 'ne répond plus' : delay !== null && `${Math.round(delay)} ms`].filter(Boolean).join(', ') }}</small></span>
          <span :class="{ ready: isReady || isDriving }">{{ isDriving ? (isRace && isDone ? 'Arrivé' : 'Sur la route') : isReady ? 'Prêt' : isHost ? '' : 'Pas prêt' }}</span>
        </li>
      </ul>
      <button v-if="isOn && !isRace" type="button" class="all go" @click="catchUp">Rejoindre la balade</button>
      <template v-else-if="lobbyView.isHost">
        <button type="button" class="all go" @click="launch">{{ isOn ? 'Relancer la course pour tous' : `Lancer ${outing}` }}</button>
        <p class="note">{{ isRace ? 'Seuls ceux qui sont prêts, ou déjà sur la route, prennent le départ.' : 'Ceux qui ne sont pas prêts pourront vous rejoindre en route.' }}</p>
      </template>
      <button v-else type="button" class="all go" :aria-pressed="me?.isReady" @click="setReady(!me?.isReady)">{{ me?.isReady ? 'Je ne suis plus prêt' : 'Je suis prêt' }}</button>

      <h2>Partie</h2>
      <div v-if="lobbyView.isHost && lobbyView.rules && !isOn" class="fields">
        <label>Parcours
          <select :value="lobbyView.rules.stage" @change="change({ stage: valueOf($event) })">
            <option v-for="{ stage } in courses" :key="stage.id" :value="stage.id">{{ stage.name }}</option>
          </select>
        </label>
        <label>Mode
          <select :value="lobbyView.rules.mode" @change="change({ mode: valueOf($event) as Rules['mode'] })">
            <option v-for="(name, id) in MODES" :key="id" :value="id">{{ name }}</option>
          </select>
        </label>
        <label>Météo
          <select :value="lobbyView.rules.weather" @change="change({ weather: valueOf($event) as Rules['weather'] })">
            <option value="changing">{{ CHANGING }}</option>
            <option v-for="({ name }, id) in weatherSettings.kinds" :key="id" :value="id">{{ name }}</option>
          </select>
        </label>
        <label>Date
          <select :value="lobbyView.rules.month" @change="change({ month: Number(valueOf($event)) })">
            <option v-for="(name, i) in MONTHS" :key="name" :value="i">{{ name }}</option>
          </select>
        </label>
        <label>Heure
          <select :value="lobbyView.rules.hour" @change="change({ hour: Number(valueOf($event)) })">
            <option v-for="hour in 24" :key="hour" :value="hour - 1">{{ hour - 1 }} h</option>
          </select>
        </label>
        <label>Usure et chauffe
          <select :value="lobbyView.rules.strain" @change="change({ strain: valueOf($event) as Rules['strain'] })">
            <option v-for="({ name }, id) in strainLevels" :key="id" :value="id">{{ name }}</option>
          </select>
        </label>
      </div>
      <dl v-else>
        <template v-for="[name, value] in conditions" :key="name">
          <dt>{{ name }}</dt>
          <dd>{{ value }}</dd>
        </template>
      </dl>
      <p class="note">{{ isOn ? `Le parcours et la météo ne changent plus pendant ${outing}.` : lobbyView.isHost ? 'Un changement demande à chacun de se redire prêt.' : "C'est l'hôte qui choisit." }}</p>
    </template>
    <button type="button" class="quit" @click="leaveLobby">Quitter le salon</button>
  </template>
</template>

<style scoped>
input[type='text'] {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 0.5rem 0.75rem;
  font: inherit;
  color: inherit;
  background: #1b2740;
  border: 1px solid var(--muted);
  border-radius: 0.35rem;
}
.join {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.6rem;
  align-items: center;
}
.room {
  margin-top: 1rem;
}
strong.code {
  font-size: 2rem;
  letter-spacing: 0.18em;
}
input.code {
  letter-spacing: 0.18em;
  text-transform: uppercase;
}
button:disabled {
  cursor: default;
  opacity: 0.55;
}
.player {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 0.75rem;
  align-items: center;
  padding: 0.5rem 0.75rem;
  background: #131d30;
  border-radius: 0.35rem;
}
.player.away {
  opacity: 0.55;
}
.player small {
  display: block;
}
.paint {
  width: 1.8rem;
  height: 1.8rem;
  border: 2px solid rgb(255 255 255 / 25%);
  border-radius: 0.35rem;
}
.ready {
  color: #6fd39a;
}
.go {
  margin-top: 0.6rem;
}
dl {
  display: grid;
  grid-template-columns: 1fr minmax(0, 12.5rem);
  gap: 0.4rem 1rem;
  margin: 0;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
}
.quit {
  margin-top: 1.5rem;
}
</style>
