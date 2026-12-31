import {
  BoxGeometry,
  DoubleSide,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Path,
  Shape,
  ShapeGeometry,
  Vector3,
  type Material,
  type Object3D,
} from 'three'
import { POINT_SPACING, type Track, type Tunnel } from '../track'
import type { Plan } from './plots'
import { sweep, type Section } from './sweep'
import { tunnelArch, WALKWAY, type TunnelArch } from '../tunnel'

const ARCH_STEPS = 14
const PIECE = 320 / POINT_SPACING // road points built together
const LAMP_EVERY = 12 / POINT_SPACING
const PORTAL_SIDE = 6
const PORTAL_TOP = 2.5

/** The arch, from the left foot to the right one. */
function outline({ halfWidth, wallHeight, crown }: TunnelArch): Section {
  const arc = Array.from({ length: ARCH_STEPS + 1 }, (_, k): Section[number] => {
    const angle = Math.PI * (1 - k / ARCH_STEPS)
    return [halfWidth * Math.cos(angle), wallHeight + (crown - wallHeight) * Math.sin(angle)]
  })
  return [[-halfWidth, 0], ...arc, [halfWidth, 0]]
}

const archAt = (track: Track, tunnel: Tunnel, i: number) => tunnelArch(track.halfWidths[i]!, tunnel.clearance)

export function planTunnels(tracks: Track[]): Plan {
  // The lining glows a little: the lamps are only drawn, they do not light it.
  const lining = new MeshLambertMaterial({
    color: 0x8d8a80,
    emissive: 0xffa040,
    emissiveIntensity: 0.07,
    side: DoubleSide,
    dithering: true,
  })
  const concrete = new MeshLambertMaterial({ color: 0x6b6d69, side: DoubleSide, dithering: true })
  const lamp = new MeshLambertMaterial({ color: 0xffc070, emissive: 0xffa84a, emissiveIntensity: 2.5 })
  const bulb = new BoxGeometry(0.35, 0.1, 0.35)
  const plots = tracks.flatMap((track) => track.tunnels.flatMap((tunnel) => {
    const pieces = Math.max(1, Math.round((tunnel.to - tunnel.from) / PIECE))
    const cut = (k: number) => Math.round(tunnel.from + ((tunnel.to - tunnel.from) * k) / pieces)
    return Array.from({ length: pieces }, (_, k) => {
      const [from, to] = [cut(k), cut(k + 1)]
      const [x, , z] = track.points[(from + to) >> 1]!
      return {
        x, z,
        *build(): Iterable<Object3D> {
          yield createTube(track, { ...tunnel, from, to }, lining)
          yield createLamps(track, { ...tunnel, from, to }, bulb, lamp)
          if (from === tunnel.from) yield createPortal(track, tunnel, from, concrete)
          if (to === tunnel.to) yield createPortal(track, tunnel, to, concrete)
        },
      }
    })
  }))
  return plots.length ? { plots, materials: [lining, concrete], instanced: [lamp] } : { plots }
}

function createTube(track: Track, tunnel: Tunnel, material: Material): Mesh {
  const mesh = new Mesh(
    sweep(track, tunnel.from, tunnel.to, (i) => {
      const road = track.halfWidths[i]!
      // The walls stand on two walkways: a kerb, then a flat strip.
      return [
        [-road, 0],
        [-road, 0.25],
        [-road - WALKWAY, 0.25],
        ...outline(archAt(track, tunnel, i)).slice(1, -1),
        [road + WALKWAY, 0.25],
        [road, 0.25],
        [road, 0],
      ]
    }),
    material,
  )
  mesh.userData.solid = 'wall'
  return mesh
}

/** A concrete face around each mouth, which also hides where the ground is cut open. */
function createPortal(track: Track, tunnel: Tunnel, i: number, material: Material): Mesh {
  const arch = archAt(track, tunnel, i)
  const side = arch.halfWidth + PORTAL_SIDE
  const top = arch.crown + PORTAL_TOP
  const face = new Shape().moveTo(-side, -3).lineTo(side, -3).lineTo(side, top).lineTo(-side, top)
  const mouth = new Path()
  outline(arch).forEach(([x, y], k) => (k ? mouth.lineTo(x, y) : mouth.moveTo(x, y)))
  face.holes.push(mouth)

  const [x, y, z] = track.pointAt(i, 0, 0)
  const [rightX, , rightZ] = track.pointAt(i, 1, 0)
  const right = new Vector3(rightX - x, 0, rightZ - z)
  const up = new Vector3(0, 1, 0)
  const mesh = new Mesh(new ShapeGeometry(face), material)
  mesh.userData.solid = 'wall'
  mesh.matrixAutoUpdate = false
  mesh.matrix.makeBasis(right, up, right.clone().cross(up)).setPosition(x, y, z)
  return mesh
}

function createLamps(track: Track, tunnel: Tunnel, bulb: BoxGeometry, material: Material): InstancedMesh {
  const count = Math.max(1, Math.floor((tunnel.to - tunnel.from) / LAMP_EVERY))
  const lamps = new InstancedMesh(bulb, material, count)
  const matrix = new Matrix4()
  for (let k = 0; k < count; k++) {
    const i = Math.min(tunnel.to, tunnel.from + Math.round((k + 0.5) * LAMP_EVERY))
    lamps.setMatrixAt(k, matrix.setPosition(...track.pointAt(i, 0, archAt(track, tunnel, i).crown - 0.12)))
  }
  return lamps
}
