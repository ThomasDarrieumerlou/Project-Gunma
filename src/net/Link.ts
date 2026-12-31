// The only file that knows how players find each other. Another service would only change this one.
import { joinRoom, type Room } from 'trystero'

/** Never sent as it is: the relays only see a hash of it and of the code. */
const APP = 'project-gunma'
export const MAX_PLAYERS = 4
/** No 0, O, 1, I or L: a code is read aloud and typed. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const CODE_LENGTH = 6
const FAST = 100 // number of our channel, the same on both sides
const FULL = 4096 // bytes waiting to leave: the network is late, and an old position is worth nothing

export const createCode = (random = crypto.getRandomValues(new Uint32Array(CODE_LENGTH))): string => Array.from(random, (n) => LETTERS[n % LETTERS.length]).join('')
/** What was typed, as a code. Null when it cannot be one. */
export function readCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, '')
  return code.length === CODE_LENGTH && [...code].every((letter) => LETTERS.includes(letter)) ? code : null
}

export type LinkError = 'full' | 'blocked' | 'relays'
/** How two players reach each other. Browsers hide the local addresses, so the same network cannot be told from the internet. */
export type Path = 'direct' | 'relay' | 'unknown'

export interface LinkEvents {
  join(peer: string): void
  leave(peer: string): void
  /** From the fast channel. Some never come, some come late. */
  data(peer: string, data: ArrayBuffer): void
  error(kind: LinkError, detail: string): void
}

/** Joins the players who have the same code. Each one talks to all the others. */
export class Link {
  private readonly room: Room
  private readonly channels = new Map<string, RTCDataChannel>()

  constructor(code: string, private readonly events: LinkEvents) {
    this.room = joinRoom({ appId: APP, maxUsers: MAX_PLAYERS, identity: 'none' }, code)
    this.room.onPeerJoin(({ peerId }) => this.open(peerId))
    this.room.onPeerLeave(({ peerId }) => this.close(peerId))
    this.room.onError(({ code: kind, message }) => {
      if (kind === 'room-full') events.error('full', message)
      if (kind === 'peer-connect-failed') events.error('blocked', message)
      if (kind === 'relay-failed') events.error('relays', message)
    })
  }

  get peers(): string[] {
    return [...this.channels].filter(([, { readyState }]) => readyState === 'open').map(([peer]) => peer)
  }

  /** To one player, or to all. Dropped rather than late. */
  send(data: ArrayBuffer, to?: string): void {
    for (const [peer, channel] of this.channels) {
      if ((!to || to === peer) && channel.readyState === 'open' && channel.bufferedAmount < FULL) channel.send(data)
    }
  }

  async pathTo(peer: string): Promise<Path> {
    const stats = await this.room.getPeers()[peer]?.connection?.getStats()
    if (!stats) return 'unknown'
    const all = [...stats.values()]
    const chosen = all.find(({ type }) => type === 'transport')?.selectedCandidatePairId
    // Firefox has no transport: it marks the pair itself.
    const pair = all.find((entry) => entry.type === 'candidate-pair' && (chosen ? entry.id === chosen : entry.selected || (entry.nominated && entry.state === 'succeeded')))
    const kinds = [pair?.localCandidateId, pair?.remoteCandidateId].map((id) => all.find((entry) => entry.id === id)?.candidateType)
    if (kinds.includes('relay')) return 'relay'
    return pair ? 'direct' : 'unknown'
  }

  async leave(): Promise<void> {
    for (const channel of this.channels.values()) channel.close()
    this.channels.clear()
    await this.room.leave()
  }

  /** The channel of Trystero sends again what was lost, and holds back all that follows: positions need their own, on the same connection. */
  private open(peer: string): void {
    const connection = this.room.getPeers()[peer]?.connection
    if (!connection) return
    const channel = connection.createDataChannel('fast', { negotiated: true, id: FAST, ordered: false, maxRetransmits: 0 })
    channel.binaryType = 'arraybuffer'
    channel.onopen = () => this.events.join(peer)
    channel.onmessage = ({ data }) => data instanceof ArrayBuffer && this.events.data(peer, data)
    channel.onclose = () => this.close(peer)
    this.channels.set(peer, channel)
  }

  private close(peer: string): void {
    if (this.channels.delete(peer)) this.events.leave(peer)
  }
}
