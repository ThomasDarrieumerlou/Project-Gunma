// The only file that knows how players find each other. Another service would only change this one.
import { joinRoom, type JsonValue, type MessageAction, type Room } from 'trystero'

/** Never sent as it is: the relays only see a hash of it and of the code. */
const APP = 'project-gunma'
export const MAX_PLAYERS = 4
const BIGGEST = { card: 4096, note: 32_768 } // bytes
const FAST = 100 // number of our channel, the same on both sides
const FULL = 4096 // bytes waiting to leave: the network is late, and an old position is worth nothing

export type LinkError = 'full' | 'blocked' | 'relays'
/** How two players reach each other. Browsers hide the local addresses, so the same network cannot be told from the internet. */
export type Path = 'direct' | 'relay' | 'unknown'

export interface LinkEvents {
  join(peer: string): void
  leave(peer: string): void
  /** From the fast channel. Some never come, some come late. */
  data(peer: string, data: ArrayBuffer): void
  /** What a player told with `tell`. It can be anything. */
  card?(peer: string, card: unknown): void
  /** What the game of a player told with `note`. It can be anything. */
  note?(peer: string, note: unknown): void
  error(kind: LinkError, detail: string): void
}

/** Joins the players who have the same code. Each one talks to all the others. */
export class Link {
  private readonly room: Room
  private readonly cards: MessageAction<JsonValue>
  private readonly notes: MessageAction<JsonValue>
  private readonly channels = new Map<string, RTCDataChannel>()

  constructor(code: string, private readonly events: LinkEvents) {
    this.room = joinRoom({ appId: APP, maxUsers: MAX_PLAYERS, identity: 'none' }, code)
    this.cards = this.room.makeAction<JsonValue>('card')
    this.cards.onReceive(({ byteLength }) => byteLength <= BIGGEST.card)
    this.cards.onMessage((card, { peerId }) => events.card?.(peerId, card))
    this.notes = this.room.makeAction<JsonValue>('note')
    this.notes.onReceive(({ byteLength }) => byteLength <= BIGGEST.note)
    this.notes.onMessage((note, { peerId }) => events.note?.(peerId, note))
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

  /** To one player, or to all. Always gets there, however late. */
  tell(card: object, to?: string): void {
    // Whoever leaves meanwhile does not need it.
    this.cards.send(card as JsonValue, { target: to ?? null }).catch(() => {})
  }

  /** The same, from game to game. */
  note(note: object, to?: string): void {
    this.notes.send(note as JsonValue, { target: to ?? null }).catch(() => {})
  }

  /** How the others name this player. */
  async whoAmI(): Promise<string> {
    return (await this.room.getSelf()).peerId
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
