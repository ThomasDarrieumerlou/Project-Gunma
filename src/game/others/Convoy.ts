import { Group, MathUtils, Quaternion, Vector3, type Camera } from 'three'
import type { HeardEngine } from '../audio/EngineVoice'
import type { Car, Controls } from '../car'
import type { Wreck } from '../damage/Wreck'
import { stockSetup } from '../vehicles/setup'
import type { VehicleSpec } from '../vehicles/spec'
import type { Companion, Company } from './Company'
import { NameTag } from './NameTag'
import { readBlow, readNote, words, writeBlows, type WordId } from './notes'
import { OtherCar, OtherCarShape } from './OtherCar'
import { POSE_SIZE, PROGRESS, readPose, TURN, type Pose } from './pose'
import { Stream } from './Stream'

export const MOST = 3 // other players
const EVERY = 48 // milliseconds: three pictures out of sixty per second
const BEAT = 1000 // milliseconds: still there, even while nothing is drawn
const SILENT = 3500 // milliseconds without news before a player is said to be away
const HEAD = 4 // stamp, state, revs and load of the engine, before the pose
const BYTES = (HEAD + POSE_SIZE) * Float64Array.BYTES_PER_ELEMENT
const SOUND = 340 // m/s
const ABOVE = 0.9 // metres from the roof to the name

export const convoySettings = {
  /** Metres to the car or to the camera: as clear as `least` at the first, and solid from the second. */
  fade: [3.5, 8],
  least: 0.12,
  /** Of a player who is not driving. */
  away: 0.45,
  /** Metres at which an engine is half as loud as right here, and from which it cannot be heard. */
  heard: { half: 9, end: 160 },
  /** Milliseconds a message stays. */
  said: 5000,
} as const

export interface OtherReading {
  id: string
  name: string
  x: number
  z: number
  color: number
  isAway: boolean
  /** Radians, as for the car of the player. */
  heading: number
  /** On the stage, 0 to 1. */
  progress: number
  /** When the car was there, in milliseconds on the clock of the room. */
  stamp: number
}

export interface Message {
  id: string
  /** Null for the player. */
  name: string | null
  text: string
}

interface Seat {
  car: OtherCar
  tag: NameTag
  stream: Stream
  /** Null while nobody sits there. */
  who: Companion | null
  isAway: boolean
  engine: { rpm: number; load: number }
  /** Metres to the camera. */
  distance: number
  heard: HeardEngine
  /** What is known of the damage: as many repairs, and hits since. */
  repairs: number
  hits: number
}
const SILENCE: HeardEngine = { rpm: 0, load: 0, volume: 0, pan: 0 }
const way = new Vector3()
const turn = new Quaternion()

/** The cars of the other players, and the news of this one for them. */
export class Convoy {
  readonly root = new Group()
  private readonly seats: Seat[]
  /** This player reads a menu, or the map. */
  private isBusy = false
  private readonly pose = new Float32Array(POSE_SIZE)
  private mine: Pose | null = null
  private sentAt = -Infinity
  private engine = [0, 0]
  /** Of the damage of this car, already told. */
  private told = { repairs: 0, hits: 0 }
  private messages: (Message & { until: number })[] = []
  private readonly timer = setInterval(() => this.sendAgain(BEAT * 0.9), BEAT)

  /** `wreck`: the damage of this car, for the others. */
  constructor(private readonly vehicle: VehicleSpec, private readonly company: Company, private readonly wreck: Wreck) {
    // All of them now: a car made during the game would have to wait for its shaders.
    this.seats = Array.from({ length: MOST }, () => {
      const seat: Seat = { car: new OtherCar(new OtherCarShape(vehicle, true)), tag: new NameTag(), stream: new Stream(), who: null, isAway: false, engine: { rpm: 0, load: 0 }, distance: Infinity, heard: SILENCE, repairs: 0, hits: 0 }
      seat.car.setOpacity(0)
      seat.tag.sprite.visible = false
      this.root.add(seat.car.root, seat.tag.sprite)
      return seat
    })
    company.listen({ data: (peer, data) => this.receive(peer, data), note: (peer, note) => this.readNote(peer, note) })
    document.addEventListener('visibilitychange', this.onHidden)
  }

  /** Tells the others where this car is. `stamp`: when it was there, on the clock of the room. */
  tell(car: Car, controls: Controls, progress: number, stamp: number): void {
    if (stamp - this.sentAt < EVERY) return
    this.mine = readPose(car, controls, progress)
    this.engine = [car.rpm, car.isShifting ? 0 : Math.max(0, controls.throttle)]
    this.send(stamp)
  }

  setBusy(isBusy: boolean): void {
    if (isBusy === this.isBusy) return
    this.isBusy = isBusy
    this.sendAgain()
  }

  /** `now`: of the picture, on the clock of the room. */
  update(player: Vector3, camera: Camera, now: number, delta: number): void {
    const eye = camera.position
    this.seat()
    this.tellDamage()
    this.messages = this.messages.filter(({ until }) => until > now)
    for (const seat of this.seats) {
      const { car, tag, stream, who, isAway } = seat
      const isHere = !!who && stream.at(now, this.pose)
      tag.sprite.visible = isHere
      if (!isHere) {
        car.setOpacity(0)
        seat.heard = SILENCE
        seat.distance = Infinity
        continue
      }
      car.show(this.pose, delta)
      const { position } = car.root
      const distance = position.distanceTo(eye)
      this.hear(seat, camera, distance, delta)
      const whole = isAway || stream.silence(now) > SILENT ? convoySettings.away : 1
      car.setOpacity(whole * MathUtils.lerp(convoySettings.least, 1, MathUtils.smoothstep(Math.min(distance, position.distanceTo(player)), ...convoySettings.fade)))
      tag.sprite.position.copy(position).y += this.vehicle.dimensions.height + ABOVE
      tag.resize(distance)
      const said = this.messages.find(({ id }) => id === who.id)
      tag.write(said ? `${who.name} : ${said.text}` : this.nameOf({ who, isAway, stream }, now))
    }
  }

  /** The engines around, one for each seat. */
  get engines(): HeardEngine[] {
    return this.seats.map(({ heard }) => heard)
  }

  /** What was said lately, by this player too. */
  get said(): Message[] {
    return this.messages.map(({ id, name, text }) => ({ id, name, text }))
  }

  say(word: WordId): void {
    this.company.note({ kind: 'say', word })
    this.keep(this.company.id, null, word)
  }

  /** Where everybody was last seen. */
  read(): OtherReading[] {
    const now = this.company.now()
    return this.seats.flatMap(({ who, stream, isAway }) => {
      const pose = stream.latest
      if (pose) way.set(0, 0, -1).applyQuaternion(turn.fromArray(pose, TURN))
      return who && pose ? [{ id: who.id, name: who.name, x: pose[0]!, z: pose[2]!, color: who.look.paint, isAway: isAway || stream.silence(now) > SILENT, heading: Math.atan2(-way.x, -way.z), progress: pose[PROGRESS]!, stamp: stream.latestAt }] : []
    })
  }

  dispose(): void {
    clearInterval(this.timer)
    document.removeEventListener('visibilitychange', this.onHidden)
    this.company.listen(null)
    for (const { tag } of this.seats) tag.dispose()
  }

  private nameOf({ who, isAway, stream }: Pick<Seat, 'who' | 'isAway' | 'stream'>, now: number): string {
    return `${who!.name}${isAway || stream.silence(now) > SILENT ? ' (absent)' : ''}`
  }

  /** A seat for each one on the road, and an empty one for who left. */
  private seat(): void {
    const { companions } = this.company
    for (const seat of this.seats) if (seat.who && !companions.some(({ id }) => id === seat.who!.id)) seat.who = null
    for (const companion of companions) {
      const seat = this.seats.find(({ who }) => who?.id === companion.id) ?? this.seats.find(({ who }) => !who)
      if (!seat || seat.who === companion) continue
      if (seat.who?.id !== companion.id) {
        Object.assign(seat, { stream: new Stream(), isAway: false, repairs: 0, hits: 0 })
        seat.car.shape.repair()
        this.company.note({ kind: 'hello' }, companion.id)
      }
      seat.who = companion
      seat.car.dress({ ...stockSetup, ...companion.look })
    }
  }

  private receive(peer: string, data: ArrayBuffer): void {
    if (data.byteLength !== BYTES) return
    const seat = this.seats.find(({ who }) => who?.id === peer)
    const numbers = new Float64Array(data)
    if (!seat || !numbers.every(Number.isFinite)) return
    seat.isAway = numbers[1] !== 0
    seat.engine = { rpm: MathUtils.clamp(numbers[2]!, 0, this.vehicle.physics.engine.maxRpm * 1.1), load: MathUtils.clamp(numbers[3]!, 0, 1) }
    seat.stream.add(numbers[0]!, Float32Array.from(numbers.subarray(HEAD)), this.company.now())
  }

  /** From another player, already in a seat: they told they drive before anything else. */
  private readNote(peer: string, sent: unknown): void {
    const note = readNote(sent)
    this.seat()
    const seat = this.seats.find(({ who }) => who?.id === peer)
    if (!note || !seat) return
    if (note.kind === 'hello') return this.company.note(writeBlows(this.wreck.repairs, this.wreck.blows), peer)
    if (note.kind === 'say') return this.keep(peer, seat.who!.name, note.word)
    const { shape } = seat.car
    if (note.repairs !== seat.repairs) {
      shape.repair()
      Object.assign(seat, { repairs: note.repairs, hits: 0 })
    }
    shape.dent(note.blows.slice(Math.max(0, seat.hits - note.from)).map(readBlow))
    seat.hits = Math.max(seat.hits, note.from + note.blows.length)
  }

  /** One at a time for each player. */
  private keep(id: string, name: string | null, word: WordId): void {
    this.messages = [...this.messages.filter((message) => message.id !== id), { id, name, text: words[word], until: this.company.now() + convoySettings.said }]
  }

  private tellDamage(): void {
    const { wreck: { repairs, blows }, told } = this
    if (repairs === told.repairs && blows.length === told.hits) return
    this.company.note(writeBlows(repairs, blows, repairs === told.repairs ? told.hits : 0))
    this.told = { repairs, hits: blows.length }
  }

  /** Louder when near, on its side, and higher when it comes than when it goes. */
  private hear(seat: Seat, camera: Camera, distance: number, delta: number): void {
    const { half, end } = convoySettings.heard
    const coming = Number.isFinite(seat.distance) && delta > 0 ? MathUtils.clamp((seat.distance - distance) / delta, -SOUND / 5, SOUND / 5) : 0
    seat.distance = distance
    way.copy(seat.car.root.position).applyMatrix4(camera.matrixWorldInverse)
    seat.heard = {
      rpm: seat.engine.rpm * (1 + coming / SOUND),
      load: seat.engine.load,
      volume: (half / (half + distance)) * (1 - MathUtils.smoothstep(distance, end / 2, end)),
      pan: MathUtils.clamp((0.8 * way.x) / Math.max(4, distance), -1, 1),
    }
  }

  private send(stamp: number): void {
    if (!this.mine) return
    this.sentAt = stamp
    this.company.send(Float64Array.of(stamp, this.isBusy || document.hidden ? 1 : 0, ...this.engine, ...this.mine).buffer)
  }

  /** The last news once more, unless there were some for `after` milliseconds. */
  private sendAgain(after = 0): void {
    const now = this.company.now()
    if (now - this.sentAt >= after) this.send(now)
  }

  private readonly onHidden = () => this.sendAgain()
}
