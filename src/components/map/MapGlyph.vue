<script setup lang="ts">
import { glyphs, type Glyph } from '../../map/glyphs'

defineProps<{ name: Glyph }>()
</script>

<template>
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path :d="glyphs[name]" /></svg>
</template>
