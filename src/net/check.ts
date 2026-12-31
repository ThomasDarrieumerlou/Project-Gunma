// The page reseau.html: tells whether two devices can play together, and how well.
import { createCode, readCode } from './code'
import { Link, type LinkError, type Path } from './Link'
import { Probe } from './Probe'

const RATE = 20 // messages per second, as for the positions of the cars
const SLOW = 20 // seconds without anybody before saying so

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const [form, input, button, state, list] = [find('form'), find<HTMLInputElement>('code'), find<HTMLButtonElement>('go'), find('state'), find('peers')]

const errors: Record<LinkError, string> = {
  full: 'Le salon est plein.',
  blocked: "L'autre appareil est trouvé, mais un des deux réseaux bloque la connexion directe.",
  relays: 'Un relais public ne répond pas. Les autres sont essayés.',
}
const paths: Record<Path, string> = { direct: 'direct', relay: 'par un relais', unknown: 'inconnu' }

interface Peer {
  probe: Probe
  /** Milliseconds from the press on the button. */
  took: number
  path: Path
}
const peers = new Map<string, Peer>()
let link: Link | null = null
let since = 0
let timer = 0

function show() {
  list.replaceChildren(...[...peers.values()].map(({ probe, took, path }, i) => {
    const { reading } = probe
    const rows = [
      ['Connecté en', `${(took / 1000).toFixed(1)} s`],
      ['Chemin', paths[path]],
      ...(reading ? [
        ['Aller-retour', `${Math.round(reading.usual)} ms, parfois ${Math.round(reading.slow)} ms`],
        ['Messages perdus', `${(100 * reading.lost).toFixed(1)} % sur ${reading.sent}`],
        ['Verdict', reading.sent < 10 * RATE ? 'mesure en cours…' : reading.usual < 120 && reading.lost < 0.03 ? 'très bien pour jouer' : reading.usual < 250 && reading.lost < 0.1 ? 'jouable' : 'trop lent ou instable'],
      ] : []),
    ]
    const section = document.createElement('section')
    const title = document.createElement('h2')
    title.textContent = `Appareil ${i + 1}`
    const table = document.createElement('dl')
    for (const [name, value] of rows) {
      const [term, detail] = [document.createElement('dt'), document.createElement('dd')]
      term.textContent = name!
      detail.textContent = value!
      table.append(term, detail)
    }
    section.append(title, table)
    return section
  }))
}

function start(code: string) {
  since = performance.now()
  let hasMet = false
  state.textContent = "Recherche de l'autre appareil…"
  const mine = (link = new Link(code, {
    join: (id) => {
      hasMet = true
      const peer: Peer = { probe: new Probe((data) => mine.send(data, id)), took: performance.now() - since, path: 'unknown' }
      peers.set(id, peer)
      state.textContent = 'Connecté. Laisse les deux pages ouvertes et visibles.'
      setTimeout(() => void mine.pathTo(id).then((path) => (peer.path = path)), 1000)
    },
    leave: (id) => {
      peers.delete(id)
      if (link === mine) state.textContent = "L'autre appareil est parti."
      show()
    },
    data: (id, data) => peers.get(id)?.probe.receive(data, performance.now()),
    error: (kind) => {
      if (!hasMet) state.textContent = errors[kind]
    },
  }))
  let ticks = 0
  timer = window.setInterval(() => {
    const now = performance.now()
    for (const { probe } of peers.values()) probe.ask(now)
    if (++ticks % RATE) return
    if (peers.size) show()
    else if (!hasMet && ticks === SLOW * RATE) state.textContent = "Personne pour l'instant. Vérifie que le code est le même sur les deux appareils."
  }, 1000 / RATE)
}

async function stop() {
  clearInterval(timer)
  const old = link
  link = null
  peers.clear()
  show()
  await old?.leave()
}

input.value = readCode(location.hash.slice(1)) ?? createCode()
form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const isOn = Boolean(link)
  button.disabled = true
  await stop()
  button.disabled = false
  button.textContent = isOn ? 'Se connecter' : 'Se déconnecter'
  input.readOnly = !isOn
  state.textContent = 'Déconnecté.'
  if (isOn) return
  const code = readCode(input.value)
  if (!code) {
    button.textContent = 'Se connecter'
    input.readOnly = false
    state.textContent = 'Un code fait 6 lettres ou chiffres, sans 0, O, 1, I ni L.'
    return
  }
  input.value = code
  history.replaceState(null, '', `#${code}`) // the address can be sent to the other device
  start(code)
})
addEventListener('pagehide', () => void stop())
