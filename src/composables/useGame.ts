import { onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref } from 'vue'
import { audioSettings } from '../audioSettings'
import { readBest, saveBest } from '../bestTimes'
import { carSetup } from '../carSetup'
import { isModified } from '../game/vehicles/setup'
import { gameSettings, raceWeather, startDate, weatherFor } from '../gameSettings'
import { plantLevels } from '../game/scenery/plants/plantSettings'
import { drawings } from '../game/view/drawing'
import { qualities } from '../game/view/quality'
import { Game, type RaceSnapshot, type Service } from '../game/Game'
import type { Area } from '../game/view/View'
import { loadMapAssets, type Course, type MapAssets } from '../game/maps'
import { strainLevels } from '../game/strain'
import { loadJolt } from '../game/physics/jolt'
import { pad } from '../gamepad'
import type { GameMode } from '../game/race'
import { stagePoints, type Place, type RoadData } from '../game/track'

const HUD_EVERY = 50 // milliseconds: nobody reads faster, and the browser draws the whole interface again each time

/** Ties the game to the life of a component and exposes its state to the interface. */
export function useGame(canvas: Readonly<Ref<HTMLCanvasElement | null>>, { map, stage }: Course, mode: GameMode) {
  // Shallow: Vue must never make Three.js objects or the road points reactive.
  const snapshot = shallowRef<RaceSnapshot | null>(null)
  const roads = shallowRef<RoadData['points'][]>([])
  const assets = shallowRef<MapAssets | null>(null)
  // Of the menu: it cannot change during a game.
  const raced = raceWeather(gameSettings.weather)
  const { strain } = gameSettings
  const modified = isModified(carSetup) // no garage against the clock
  const best = ref(readBest(stage.id, raced, strain, modified))
  const isRecord = ref(false)
  const error = ref<string | null>(null)

  const loading = new AbortController()
  let game: Game | undefined
  let shownAt = 0

  function onFrame(next: RaceSnapshot) {
    const now = performance.now()
    if (next.phase === snapshot.value?.phase && now - shownAt < HUD_EVERY) return
    shownAt = now
    if (next.phase === 'ready') isRecord.value = false
    if (next.phase === 'finished' && snapshot.value?.phase === 'racing') {
      if (best.value === null || next.time < best.value) {
        best.value = next.time
        isRecord.value = true
        saveBest(stage.id, raced, strain, modified, next.time)
      }
    }
    gameSettings.view = next.view // the same as last time in the next game
    snapshot.value = next
  }

  onMounted(async () => {
    try {
      const [loaded, jolt] = await Promise.all([loadMapAssets(map.id, loading.signal), loadJolt()])
      if (loading.signal.aborted || !canvas.value) return
      const { data } = loaded
      roads.value = mode === 'free' ? data.roads.map((road) => road.points) : data.stages.filter(({ id }) => id === stage.id).map((part) => stagePoints(data, part))
      game = new Game(jolt, canvas.value, loaded, { mode, stage: stage.id, weather: weatherFor(mode), date: startDate(gameSettings.month), quality: qualities[gameSettings.quality], plants: plantLevels[gameSettings.plants], drawing: drawings[gameSettings.drawing], view: gameSettings.view, strainImpact: strainLevels[strain].impact, setup: { ...carSetup }, pad }, onFrame)
      game.setVolume(audioSettings.effects)
      assets.value = loaded
    } catch (cause) {
      if (loading.signal.aborted) return
      console.error(cause)
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  })

  watch(() => audioSettings.effects, (volume) => game?.setVolume(volume))

  watch(carSetup, (setup) => game?.fit({ ...setup }))

  onBeforeUnmount(() => {
    loading.abort()
    game?.dispose()
  })

  return {
    snapshot,
    roads,
    assets,
    best,
    isRecord,
    error,
    setPaused: (paused: boolean) => game?.setPaused(paused),
    drawFromSky: (target: CanvasRenderingContext2D, area: Area, size: number) => game?.drawFromSky(target, area, size) ?? false,
    enterGarage: () => game?.enterGarage() ?? false,
    leaveGarage: () => game?.leaveGarage(),
    serve: (service: Service) => game?.serve(service),
    restart: () => game?.restart(),
    recover: () => game?.recover(),
    repair: () => game?.repair(),
    teleport: (place: Place) => game?.teleport(place),
  }
}
