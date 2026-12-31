import { ref, shallowRef, watch } from 'vue'
import { carSetup } from './carSetup'
import type { Company } from './game/others/Company'
import { lookOf, readName, type Rules } from './net/card'
import { createCode, readCode } from './net/code'
import type { Lobby, LobbyView, Notice } from './net/Lobby'

const KEY = 'project-gunma:name'
const INVITATION = '#salon-'

/** The room the player is in, from one screen to the next. Null outside of one. */
export const lobbyView = shallowRef<LobbyView | null>(null)
/** Why the last room could not be joined. */
export const refusal = ref<Notice | null>(null)
export const isConnecting = ref(false)

export const playerName = ref(readName(localStorage.getItem(KEY) ?? '') || `Pilote ${Math.ceil(Math.random() * 99)}`)
watch(playerName, (name) => localStorage.setItem(KEY, name))

/** Code of the link that opened the game, until the player gets to the shop. */
export const invitation = ref<string | null>(null)
function readInvitation(): void {
  if (!location.hash.startsWith(INVITATION)) return
  invitation.value = readCode(location.hash.slice(INVITATION.length))
  history.replaceState(null, '', location.pathname + location.search) // or the next visit would be invited again
}
readInvitation()
addEventListener('hashchange', readInvitation)
export const invitationTo = (code: string): string => `${location.origin}${location.pathname}${INVITATION}${code}`

let lobby: Lobby | null = null
/** The other players, for the game. */
export const company = (): Company | null => lobby

/** A game to join now, by these rules. Another object each time. */
export const departure = shallowRef<Rules | null>(null)
/** Games started so far, as this player knows. Null before the room answers. */
let launches: number | null = null
const depart = (view: LobbyView): void => {
  if (view.rules) departure.value = { ...view.rules }
}
export const launch = (): void => lobby?.begin()
/** Those who were not ready, or came later. */
export const catchUp = (): void => {
  if (lobbyView.value) depart(lobbyView.value)
}
export const setDriving = (isDriving: boolean): void => lobby?.setDriving(isDriving)

async function enter(code: string, rules: Rules | null): Promise<void> {
  if (isConnecting.value) return
  isConnecting.value = true
  refusal.value = null
  try {
    await leaveLobby()
    const { Lobby } = await import('./net/Lobby') // only for those who play together
    lobby = new Lobby(code, { name: readName(playerName.value) || 'Pilote', look: lookOf(carSetup) }, rules, (view) => {
      lobbyView.value = view
      if (view.isOpen) {
        const me = view.players.find(({ isMe }) => isMe)
        const isCalled = view.launch > (launches ?? view.launch)
        // On the road already, a race starts again where the player is, unless the host changed the game.
        if (me?.isDriving) {
          if (isCalled && JSON.stringify(view.rules) !== JSON.stringify(departure.value)) depart(view)
        } else if (me?.isReady && (isCalled || view.isGathering)) depart(view)
        launches = view.launch
      }
      // Nothing to wait for behind a full room, or another version of the game.
      if (view.isOpen || (view.notice !== 'full' && view.notice !== 'outdated')) return
      refusal.value = view.notice
      void leaveLobby()
    })
  } catch (cause) {
    console.error(cause)
    refusal.value = 'relays'
  } finally {
    isConnecting.value = false
  }
}

export const createLobby = (rules: Rules): Promise<void> => enter(createCode(), rules)
export const joinLobby = (code: string): Promise<void> => enter(code, null)

export async function leaveLobby(): Promise<void> {
  const old = lobby
  lobby = null
  launches = null
  lobbyView.value = null
  await old?.leave()
}

export const setReady = (isReady: boolean): void => lobby?.change({ isReady })
export const setRules = (rules: Rules): void => lobby?.setRules(rules)

watch(carSetup, (setup) => lobby?.change({ look: lookOf(setup) }))
addEventListener('pagehide', () => void leaveLobby())
