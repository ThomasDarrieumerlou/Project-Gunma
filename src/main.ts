import './moveSaves' // first
import { createApp } from 'vue'
import App from './App.vue'
import { watchGamepads } from './gamepad'

createApp(App).mount('#app')
watchGamepads()
