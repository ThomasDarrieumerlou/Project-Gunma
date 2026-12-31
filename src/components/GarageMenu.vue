<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef } from 'vue'
import { carSetup } from '../carSetup'
import type { GarageReading, Service } from '../game/Game'
import type { Mechanics } from '../game/vehicles/setup'
import { inputState } from '../gamepad'
import { LABELS } from '../gamepad/layout'
import GarageSettings from './GarageSettings.vue'
import PaintSettings from './settings/PaintSettings.vue'

const props = defineProps<{ name: string; reading: GarageReading }>()
const emit = defineEmits<{ serve: [service: Service]; close: [] }>()

const percent = (share: number) => `${Math.round(share * 100)} %`
const services = computed(() => {
  const { isDamaged, grime, tyreWear, brakeWear } = props.reading
  return [
    { id: 'body', name: 'Réparer la carrosserie', state: isDamaged ? 'abîmée' : 'intacte', isUseful: isDamaged },
    { id: 'wash', name: 'Laver la voiture', state: grime >= 0.01 ? `sale à ${percent(grime)}` : 'propre', isUseful: grime >= 0.01 },
    { id: 'tyres', name: 'Remettre des pneus neufs', state: `usés à ${percent(tyreWear)}`, isUseful: tyreWear >= 0.005 },
    { id: 'brakes', name: 'Remettre des freins neufs', state: `usés à ${percent(brakeWear)}`, isUseful: brakeWear >= 0.005 },
  ] as const
})
const useful = computed(() => services.value.filter(({ isUseful }) => isUseful))

const tabs = [['care', 'Entretien'], ['paint', 'Peinture'], ['settings', 'Réglages']] as const
const tab = ref<(typeof tabs)[number][0]>('care')
/** The car as it entered, for the gauges. */
const before: Mechanics = { tyres: carSetup.tyres, tuning: { ...carSetup.tuning } }

const panel = useTemplateRef<HTMLElement>('panel')
onMounted(() => panel.value?.querySelector<HTMLElement>('[data-pad-first]')?.focus())
</script>

<template>
  <section ref="panel" class="side-panel" role="dialog" aria-labelledby="garage-name" data-pad-scope @keydown.esc.stop.prevent="emit('close')">
    <header>
      <h1 id="garage-name">{{ name }}</h1>
      <button type="button" data-pad-back @click="emit('close')">
        Repartir
        <kbd>{{ inputState.device === 'pad' ? LABELS[inputState.family].right : 'Échap' }}</kbd>
      </button>
    </header>

    <nav class="choices" aria-label="Rayons du garage">
      <button v-for="[id, label] in tabs" :key="id" type="button" :aria-pressed="tab === id" @click="tab = id">{{ label }}</button>
    </nav>

    <template v-if="tab === 'care'">
      <button type="button" class="all" data-pad-first :aria-disabled="!useful.length" @click="useful.forEach(({ id }) => emit('serve', id))">
        {{ useful.length ? 'Tout remettre à neuf' : 'Rien à faire, la voiture est comme neuve' }}
      </button>
      <ul class="services">
        <li v-for="{ id, name: label, state, isUseful } in services" :key="id">
          <button type="button" :aria-disabled="!isUseful" @click="emit('serve', id)">{{ label }}<small>{{ state }}</small></button>
        </li>
      </ul>
    </template>

    <PaintSettings v-else-if="tab === 'paint'" />

    <GarageSettings v-else :before="before" />
  </section>
</template>
