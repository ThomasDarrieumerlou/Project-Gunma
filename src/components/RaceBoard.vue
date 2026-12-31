<script setup lang="ts">
import { computed, onMounted, useTemplateRef } from 'vue'
import { formatTime } from '../formatTime'
import type { ContestReading } from '../game/others/Contest'
import { launch, lobbyView } from '../lobby'

/** Shown to who has arrived, or given up. It goes on with the race of the others. */
const props = defineProps<{ contest: ContestReading; arrival: string }>()
defineEmits<{ quit: [] }>()

const rows = computed(() =>
  props.contest.standing.map(({ id, name, isMe, color, state, time, gap, place, isAway }) => ({
    id, name, isMe, place,
    paint: `#${color.toString(16).padStart(6, '0')}`,
    result: state === 'finished' ? formatTime(time! / 1000) : state === 'out' ? 'Abandon' : isAway ? 'Absent' : 'En course',
    gap: state === 'finished' && gap !== null ? `+${gap.toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} s` : '',
  })),
)
const mine = computed(() => rows.value.find(({ isMe }) => isMe))
const isOver = computed(() => props.contest.standing.every(({ state }) => state !== 'racing'))
const title = computed(() => {
  if (!mine.value?.place) return 'Abandon'
  return mine.value.place === 1 ? 'Victoire !' : `${mine.value.place}e place`
})

const board = useTemplateRef<HTMLElement>('board')
onMounted(() => board.value?.querySelector('button')?.focus())
</script>

<template>
  <section ref="board" class="board" aria-labelledby="board-title" data-pad-scope>
    <h1 id="board-title">{{ title }}</h1>
    <p role="status">{{ isOver ? 'La course est finie.' : `D'autres roulent encore vers ${arrival}.` }}</p>
    <ol>
      <li v-for="{ id, name, isMe, place, paint, result, gap } in rows" :key="id" :class="{ me: isMe }">
        <b>{{ place ?? '–' }}</b><i :style="{ background: paint }" /><span>{{ name }}</span><small>{{ gap }}</small><strong>{{ result }}</strong>
      </li>
    </ol>
    <div class="choices">
      <button v-if="lobbyView?.isHost" type="button" @click="launch">{{ isOver ? 'Revanche' : 'Relancer pour tous' }}</button>
      <button type="button" @click="$emit('quit')">Retour au salon</button>
    </div>
    <p v-if="!lobbyView?.isHost" class="note">L'hôte peut lancer une revanche : restez ici pour la courir.</p>
  </section>
</template>

<style scoped>
.board {
  position: absolute;
  top: 14%;
  z-index: 5; /* over the radio */
  left: 50%;
  box-sizing: border-box;
  width: min(34rem, 92vw);
  padding: 1.25rem 1.75rem;
  translate: -50% 0;
  background: rgb(10 15 24 / 88%);
  border-radius: 0.5rem;
  font-variant-numeric: tabular-nums;
}
h1 {
  margin: 0;
  font-size: 2rem;
}
p {
  margin: 0.25rem 0;
}
.note {
  color: var(--muted);
}
ol {
  display: grid;
  gap: 0.35rem;
  margin: 1rem 0;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: 1.2rem auto 1fr auto 6.5rem;
  gap: 0.75rem;
  align-items: center;
  padding: 0.5rem 0.75rem;
  background: #131d30;
  border-radius: 0.35rem;
}
li.me {
  outline: 1px solid var(--accent);
}
i {
  width: 0.9rem;
  height: 0.9rem;
  border: 1px solid #fff;
  border-radius: 50%;
}
small {
  color: var(--muted);
}
strong {
  text-align: right;
}
.choices {
  display: flex;
  gap: 0.6rem;
}
button {
  flex: 1;
  padding: 0.65rem 1rem;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: #1b2740;
  border: 1px solid transparent;
  border-radius: 0.35rem;
}
button:hover,
button:focus-visible {
  border-color: var(--accent);
}
</style>
