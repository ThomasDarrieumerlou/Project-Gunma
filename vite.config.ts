import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './', // the site lives in a subfolder on github.io
  plugins: [vue()],
  test: { testTimeout: 30_000 }, // whole mountains are loaded and driven
  build: {
    chunkSizeWarningLimit: 900, // Three.js alone exceeds the default
    rolldownOptions: { input: ['index.html', 'reseau.html'] }, // the game, and the page that tests a connection between two players
  },
})
