import { onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref } from 'vue'
import { audioSettings } from '../audioSettings'
import { readBest, recordName, saveBest } from '../bestTimes'
import { carSetup } from '../carSetup'
import { isModified } from '../game/vehicles/setup'
import { company, setDriving } from '../lobby'
import type { Rules } from '../net/card'
import { readGhost, saveGhost } from '../ghosts'
import { gameSettings, raceWeather, startDate, weatherFor } from '../gameSettings'
import { plantLevels } from '../game/scenery/plants/plantSettings'
import { drawings } from '../game/view/drawing'
import { qualities } from '../game/view/quality'
import { Game, type RaceSnapshot, type Service } from '../game/Game'
import type { Area } from '../game/view/View'
import type { WordId } from '../game/others/notes'
import { loadMapAssets, type Course, type MapAssets } from '../game/maps'
import { strainLevels } from '../game/strain'
import { loadJolt } from '../game/physics/jolt'
import { pad } from '../gamepad'
import type { GameMode } from '../game/race'
import { stagePoints, type Place, type RoadData } from '../game/track'

const HUD_EVERY = 50 // milliseconds: nobody reads faster, and the browser draws the whole interface again each time

/** Ties the game to the life of a component and exposes its state to the interface. `rules`: of a game with others. */
export function useGame(canvas: Readonly<Ref<HTMLCanvasElement | null>>, { map, stage }: Course, mode: GameMode, rules?: Rules) {
  // Shallow: Vue must never make Three.js objects or the road points reactive.
  const snapshot = shallowRef<RaceSnapshot | null>(null)
  const roads = shallowRef<RoadData['points'][]>([])
  const assets = shallowRef<MapAssets | null>(null)
  // Of the menu: it cannot change during a game.
  const raced = raceWeather(gameSettings.weather)
  const { strain } = rules ?? gameSettings
  const modified = isModified(carSetup) // no garage against the clock
  /** Between players, the start and the clock are not those of a record. */
  const best = ref(rules ? null : readBest(stage.id, raced, strain, modified))
  const isRecord = ref(false)
  const name = recordName(stage.id, raced, strain, modified)
  const error = ref<string | null>(null)

  const loading = new AbortController()
  let game: Game | undefined
  let shownAt = 0

  function onFrame(next: RaceSnapshot) {
    const now = performance.now()
    if (next.phase === snapshot.value?.phase && now - shownAt < HUD_EVERY) return
    shownAt = now
    if (next.phase === 'ready') isRecord.value = false
    if (!rules && next.phase === 'finished' && snapshot.value?.phase === 'racing') {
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
    if (rules) setDriving(true)
    try {
      const [loaded, jolt, ghost] = await Promise.all([loadMapAssets(map.id, loading.signal), loadJolt(), mode === 'race' && !rules ? readGhost(name) : null])
      if (loading.signal.aborted || !canvas.value) return
      const { data } = loaded
      roads.value = mode === 'free' ? data.roads.map((road) => road.points) : data.stages.filter(({ id }) => id === stage.id).map((part) => stagePoints(data, part))
      game = new Game(jolt, canvas.value, loaded, { mode, stage: stage.id, weather: rules ? (mode === 'race' ? raceWeather(rules.weather) : rules.weather) : weatherFor(mode), date: startDate((rules ?? gameSettings).month), hour: rules?.hour, company: rules ? company() : null, quality: qualities[gameSettings.quality], plants: plantLevels[gameSettings.plants], drawing: drawings[gameSettings.drawing], view: gameSettings.view, strainImpact: strainLevels[strain].impact, setup: { ...carSetup }, ghost, onBest: (run) => void saveGhost(name, run), pad }, onFrame)
      game.setVolume(audioSettings.effects)
      game.showGhost(gameSettings.ghost)
      assets.value = loaded
    } catch (cause) {
      if (loading.signal.aborted) return
      console.error(cause)
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  })

  watch(() => audioSettings.effects, (volume) => game?.setVolume(volume))

  watch(() => gameSettings.ghost, (isShown) => game?.showGhost(isShown))

  watch(carSetup, (setup) => game?.fit({ ...setup }))

  onBeforeUnmount(() => {
    loading.abort()
    game?.dispose()
    if (rules) setDriving(false)
  })

  return {
    snapshot,
    roads,
    assets,
    best,
    isRecord,
    error,
    setPaused: (paused: boolean) => game?.setPaused(paused),
    setMenu: (isOpen: boolean) => game?.setMenu(isOpen),
    giveUp: () => game?.giveUp(),
    say: (word: WordId) => game?.say(word),
    joinOther: (id: string) => game?.joinOther(id),
    readOthers: () => game?.readOthers() ?? [],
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
