import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import './map.css'
import { stagePoints, type MapData, type PathKind } from '../game/track'
import type { Area } from '../game/view/View'
import { iconStyles, type IconCategory, type MapIcon, type Spot } from '../mapIcons'
import { declutter, findNearest, thin, type Mark } from '../worldMap'
import { glyphs, type Glyph } from './glyphs'

export type DrawFromSky = (target: CanvasRenderingContext2D, area: Area, size: number) => boolean

/** Zoom levels and looks of the map. */
export const mapSettings = {
  zoom: { min: 11, max: 20, open: 15, spot: 16.5 },
  /** Buildings show from here on. */
  buildings: 15,
  /** On the satellite view, the roads of the game show well enough by themselves from here on. */
  bareRoads: 17.5,
  /** Pixels around a road that take a click. */
  clickReach: 14,
  /** Metres by which a drawn road may leave the real one. Smaller: slower to zoom. */
  precision: 0.4,
  /** Pixels between two names of the same road, and never less than so many metres. */
  roadNames: { pixels: 380, metres: 500 },
  /** `border` is added around the surface. `least`: narrowest on screen, in pixels. */
  roads: {
    numbered: { surface: '#fbd35c', edge: '#c98a12', least: 5, border: 2 },
    street: { surface: '#ffffff', edge: '#9aa5b5', least: 3.5, border: 2 },
  },
  /** Small roads that are not in the game, in thin lines, from a zoom on. `width`: pixels. */
  paths: {
    road: { color: '#ffffff', width: 2.5, dash: '', from: 14 },
    track: { color: '#b9a98c', width: 1.5, dash: '6 3', from: 14 },
    path: { color: '#a8b39a', width: 1.2, dash: '2 3', from: 15 },
  } satisfies Record<PathKind, object>,
  /** Power lines, with a square on each pylon. */
  power: { color: '#9a93a8', width: 1, pylon: 3, from: 14 },
  parking: '#e4e7ec',
  trip: '#1a73e8',
  tile: 512,
}

const element = (tag: string, className: string, ...children: (Node | string)[]) => {
  const made = document.createElement(tag)
  made.className = className
  made.append(...children)
  return made
}

const svg = (glyph: Glyph) => {
  const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  drawing.setAttribute('viewBox', '0 0 24 24')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', glyphs[glyph])
  drawing.append(path)
  return drawing
}

interface Line {
  layer: L.Polyline
  /** Metres. */
  width: number
  isNumbered: boolean
  isEdge: boolean
}

const PICK = 22 // pixels around the aim of a gamepad

/** The map itself, without its panels: the ground, the roads, the icons and the car. Knows nothing of Vue. */
export class MapView {
  private readonly map: L.Map
  private readonly bounds: L.LatLngBounds
  private readonly sky: L.GridLayer
  private readonly roads = L.layerGroup()
  private readonly lines: Line[] = []
  private readonly trip: L.Polyline
  private readonly names = L.layerGroup()
  /** Drawn at the first zoom that shows them. */
  private readonly details = new Map<PathKind | 'power', L.LayerGroup>()
  private readonly icons = new Map<IconCategory, L.Marker[]>()
  private readonly car: L.Marker
  private readonly pin: L.Marker
  /** The other players. */
  private readonly others = new Map<string, L.Marker>()
  private readonly arrow = element('div', 'beam')
  private buildings: L.LayerGroup | null = null
  private shown: ReadonlySet<IconCategory> = new Set()
  private isSatellite = false
  /** Pixels hidden by the panel on the left. */
  private margin = 0
  /** Zoom levels asked for, still too few to show. */
  private zooming = 0
  private waiting: { tile: HTMLCanvasElement; draw: () => boolean }[] = []
  private request = 0

  constructor(
    private readonly container: HTMLElement,
    private readonly data: MapData,
    icons: MapIcon[],
    private readonly drawFromSky: DrawFromSky,
    /** A click on an icon, on a road, or on nothing. */
    onPick: (spot: Spot | null) => void,
  ) {
    const { cols, rows, cell, originX, originZ } = data.terrain
    const { zoom, trip } = mapSettings
    this.bounds = L.latLngBounds(this.toLatLng(originX, originZ), this.toLatLng(originX + (cols - 1) * cell, originZ + (rows - 1) * cell))
    const map = (this.map = L.map(container, {
      zoomControl: false, minZoom: zoom.min, maxZoom: zoom.max, zoomSnap: 0.5, wheelPxPerZoomLevel: 90, preferCanvas: true, maxBounds: this.bounds.pad(0.5),
    }))
    map.attributionControl.setPrefix('Leaflet').addAttribution('<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>, GSI')
    L.control.scale({ imperial: false, position: 'bottomright' }).addTo(map)
    map.setView(this.bounds.getCenter(), zoom.open) // before any layer: Leaflet needs it to draw them

    // Below the roads, whatever the order in which they are switched on.
    for (const [name, order] of [['relief', 240], ['sky', 250], ['buildings', 300], ['paths', 310]] as const) map.createPane(name).style.zIndex = `${order}`
    this.sky = this.createSky()
    this.trip = L.polyline(data.stages.map((stage) => this.toPath(stagePoints(data, stage))), { color: trip, weight: 6, interactive: false })
    L.polygon(data.parkings.map(({ outline }) => [outline.map(([x, z]) => this.toLatLng(x, z))]), { pane: 'buildings', stroke: false, fillColor: mapSettings.parking, fillOpacity: 1, interactive: false }).addTo(this.roads)
    this.drawRoads()
    this.names.addTo(map)

    this.car = L.marker(map.getCenter(), {
      icon: L.divIcon({ className: 'map-car', iconSize: [22, 22], html: element('div', 'whole', this.arrow, element('span', 'point')) }),
      title: 'Votre voiture', alt: 'Votre voiture', interactive: false, keyboard: false, zIndexOffset: 1000,
    }).addTo(map)
    this.pin = L.marker(map.getCenter(), {
      icon: L.divIcon({ className: 'map-pin', iconSize: [40, 40], iconAnchor: [20, 37], html: svg('place') }),
      interactive: false, keyboard: false, zIndexOffset: 2000,
    })

    for (const icon of icons) {
      const marker = this.createIcon(icon).on('click', () => onPick(icon))
      const same = this.icons.get(icon.category)
      if (same) same.push(marker)
      else this.icons.set(icon.category, [marker])
    }
    // Any spot of a road can be reached, not only the named ones.
    map.on('click', ({ latlng }) => {
      const { x, z } = this.toMetres(latlng)
      const nearest = findNearest(data.roads, x, z, mapSettings.clickReach * this.metresPerPixel)
      if (!nearest) return onPick(null)
      const [roadX, , roadZ] = data.roads[nearest.road]!.points[nearest.index]!
      onPick({ ...nearest, name: this.roadName(nearest.road, nearest.index), localName: null, x: roadX, z: roadZ })
    })
    map.on('zoomend', () => this.refresh())
  }

  roadName(road: number, index: number): string {
    return this.data.roads[road]!.names.findLast(({ from }) => from <= index)?.name ?? ''
  }

  /** The picture of the ground, when it is ready. */
  setRelief(url: string): void {
    L.imageOverlay(url, this.bounds, { pane: 'relief' }).addTo(this.map)
  }

  /** To call each time the map comes back on screen. */
  open(car: { x: number; z: number; heading: number }): void {
    this.map.invalidateSize({ animate: false })
    this.arrow.style.rotate = `${-car.heading}rad`
    this.car.setLatLng(this.toLatLng(car.x, car.z))
    this.map.setView(this.centreFor(car.x, car.z, mapSettings.zoom.open), mapSettings.zoom.open, { animate: false })
    if (this.isSatellite) this.sky.redraw() // the light, the season and the damage may have changed
    this.refresh()
    this.drawTiles()
  }

  /** Puts the other players where they are now. */
  setOthers(others: { id: string; name: string; x: number; z: number; color: number; isAway: boolean }[]): void {
    for (const [id, marker] of this.others) {
      if (others.some((other) => other.id === id)) continue
      marker.remove()
      this.others.delete(id)
    }
    for (const { id, name, x, z, color, isAway } of others) {
      const place = this.toLatLng(x, z)
      const known = this.others.get(id)
      if (known) {
        known.setLatLng(place).setOpacity(isAway ? 0.6 : 1)
        continue
      }
      const point = element('span', 'point')
      point.style.background = `#${color.toString(16).padStart(6, '0')}`
      // An element, never HTML: the name was typed by somebody else.
      const icon = L.divIcon({ className: 'map-car', iconSize: [22, 22], html: element('div', 'whole', point, element('span', 'name', name)) })
      this.others.set(id, L.marker(place, { icon, interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(this.map))
    }
  }

  /** The map left the screen: it keeps all it has drawn, but stops working. */
  close(): void {
    cancelAnimationFrame(this.request)
    this.waiting = []
  }

  dispose(): void {
    this.close()
    this.map.remove()
  }

  setMargin(pixels: number): void {
    this.margin = pixels
  }

  setSatellite(isSatellite: boolean): void {
    this.isSatellite = isSatellite
    this.container.classList.toggle('is-satellite', isSatellite)
    this.refresh()
  }

  setShown(shown: ReadonlySet<IconCategory>): void {
    this.shown = new Set(shown)
    this.refresh()
  }

  /** Puts the pin on a spot, and the way of the time attack under its two ends. */
  select(spot: Spot | null): void {
    this.toggle(this.pin, !!spot)
    this.toggle(this.trip, spot?.category === 'race')
    if (!spot) return
    this.pin.setLatLng(this.toLatLng(spot.x, spot.z))
    this.centre(spot.x, spot.z)
  }

  centre(x: number, z: number): void {
    const zoom = Math.max(this.map.getZoom(), mapSettings.zoom.spot)
    this.map.setView(this.centreFor(x, z, zoom), zoom)
  }

  /** Shows all these spots at once. */
  fit(spots: Spot[]): void {
    if (!spots.length) return
    this.map.fitBounds(L.latLngBounds(spots.map(({ x, z }) => this.toLatLng(x, z))), { paddingTopLeft: [this.margin + 40, 90], paddingBottomRight: [80, 40], maxZoom: mapSettings.zoom.spot })
  }

  /** Without `isEased`, for small steps at each frame: Leaflet only stops at half levels, the rest waits. */
  zoomBy(levels: number, isEased = true): void {
    if (isEased) return void this.map.setZoom(this.map.getZoom() + levels)
    this.zooming += levels
    const step = Math.trunc(this.zooming * 2) / 2
    if (!step) return
    this.zooming -= step
    this.map.setZoomAround(this.middle, this.map.getZoom() + step, { animate: false })
  }

  /** Pixels. */
  panBy(x: number, y: number): void {
    this.map.panBy([x, y], { animate: false })
  }

  /** As a click in the middle of what the panel leaves free. An icon close enough comes first. */
  pickCentre(): void {
    const { map, middle } = this
    let [closest, least]: [L.Marker | null, number] = [null, PICK]
    for (const category of this.shown) {
      for (const marker of this.icons.get(category) ?? []) {
        const gap = map.latLngToContainerPoint(marker.getLatLng()).distanceTo(middle)
        if (gap < least) [closest, least] = [marker, gap]
      }
    }
    if (closest) closest.fire('click')
    else map.fire('click', { latlng: map.containerPointToLatLng(middle) })
  }

  private get middle(): L.Point {
    return this.map.getSize().add([this.margin, 0]).divideBy(2)
  }

  private get metresPerPixel(): number {
    return (40_075_016 * Math.cos((this.data.projection.lat * Math.PI) / 180)) / 2 ** (this.map.getZoom() + 8)
  }

  private toLatLng(x: number, z: number): L.LatLng {
    const { lat, lon, metresPerLat, metresPerLon } = this.data.projection
    return L.latLng(lat - z / metresPerLat, lon + x / metresPerLon)
  }

  private toMetres({ lat, lng }: L.LatLng): { x: number; z: number } {
    const { projection: origin } = this.data
    return { x: (lng - origin.lon) * origin.metresPerLon, z: (origin.lat - lat) * origin.metresPerLat }
  }

  private toPath(points: readonly (readonly [number, number, number])[]): L.LatLng[] {
    return thin(points, mapSettings.precision).map(([x, z]) => this.toLatLng(x, z))
  }

  /** Centre of the view that puts a spot in the middle of what the panel leaves free. */
  private centreFor(x: number, z: number, zoom: number): L.LatLng {
    return this.map.unproject(this.map.project(this.toLatLng(x, z), zoom).subtract([this.margin / 2, 0]), zoom)
  }

  private toggle(layer: L.Layer, isVisible: boolean): void {
    if (isVisible) layer.addTo(this.map)
    else layer.remove()
  }

  /** Brings everything in line with the zoom and with what is switched on. */
  private refresh(): void {
    const { isSatellite, map, metresPerPixel } = this
    const zoom = map.getZoom()
    for (const { layer, width, isNumbered, isEdge } of this.lines) {
      const { least, border } = mapSettings.roads[isNumbered ? 'numbered' : 'street']
      layer.setStyle({ weight: Math.max(least, width / metresPerPixel) + (isEdge ? 2 * border : 0) })
    }
    this.toggle(this.sky, isSatellite)
    this.toggle(this.roads, !isSatellite || zoom < mapSettings.bareRoads)
    for (const kind of ['road', 'track', 'path', 'power'] as const) {
      const isShown = !isSatellite && zoom >= (kind === 'power' ? mapSettings.power : mapSettings.paths[kind]).from
      if (isShown && !this.details.has(kind)) this.details.set(kind, kind === 'power' ? this.createPowerLines() : this.createPaths(kind))
      const layer = this.details.get(kind)
      if (layer) this.toggle(layer, isShown)
    }
    const hasBuildings = !isSatellite && zoom >= mapSettings.buildings
    if (hasBuildings) this.buildings ??= this.createBuildings()
    if (this.buildings) this.toggle(this.buildings, hasBuildings)
    this.placeNames()
    for (const [category, markers] of this.icons) for (const marker of markers) this.toggle(marker, this.shown.has(category))
    this.declutter()
  }

  /** Hides the names and shrinks the icons that would cover a more important one. */
  private declutter(): void {
    const marks: (Mark & { target: HTMLElement })[] = []
    const add = (marker: L.Marker, radius: number, label: number) => {
      const { x, y } = this.map.project(marker.getLatLng())
      marks.push({ x, y, radius, label, target: marker.getElement()! })
    }
    for (const category of Object.keys(iconStyles) as IconCategory[]) {
      if (!this.shown.has(category)) continue
      for (const marker of this.icons.get(category) ?? []) {
        const { title } = marker.options
        add(marker, 13, title === iconStyles[category].single ? 0 : 8 + 6.6 * title!.length)
      }
    }
    this.names.eachLayer((layer) => add(layer as L.Marker, 20, 0))
    const sizes = declutter(marks)
    marks.forEach(({ target }, i) => {
      target.classList.toggle('is-dot', sizes[i] === 'dot')
      target.classList.toggle('is-icon', sizes[i] === 'icon')
    })
  }

  private createIcon({ category, name, x, z }: MapIcon): L.Marker {
    const { symbol, color } = iconStyles[category]
    const badge = element('span', 'badge', svg(symbol))
    badge.style.background = color
    const label = element('span', 'label', name)
    label.style.color = color
    return L.marker(this.toLatLng(x, z), {
      icon: L.divIcon({ className: 'map-icon', iconSize: [24, 24], html: element('div', 'whole', badge, label) }),
      title: name, alt: name,
      keyboard: false, // focus on a spot out of view would shift the page; the search does the same job
    })
  }

  private drawRoads(): void {
    const { roads, streams } = this.data
    L.polyline(streams.map((strip) => this.toPath(strip.map(([ax, az, bx, bz]) => [(ax + bx) / 2, 0, (az + bz) / 2]))), { color: '#90cfe6', weight: 1.5, interactive: false }).addTo(this.map)
    // Streets first: the numbered roads are drawn over them. All the edges come before the surfaces, so junctions stay open.
    const drawn = roads
      .map(({ points, halfWidths, names }) => ({ path: this.toPath(points), width: 2 * halfWidths[halfWidths.length >> 1]!, isNumbered: names.some(({ name }) => /\d/.test(name)) || points.length > 5000 }))
      .sort((a, b) => Number(a.isNumbered) - Number(b.isNumbered))
    for (const isEdge of [true, false]) {
      for (const { path, width, isNumbered } of drawn) {
        const { surface, edge } = mapSettings.roads[isNumbered ? 'numbered' : 'street']
        this.lines.push({ layer: L.polyline(path, { color: isEdge ? edge : surface, interactive: false }).addTo(this.roads), width, isNumbered, isEdge })
      }
    }
  }

  /** Numbers and names of the roads, spread along them. */
  private placeNames(): void {
    this.names.clearLayers()
    const { pixels, metres } = mapSettings.roadNames
    const spacing = Math.round(Math.max(metres, pixels * this.metresPerPixel)) // one point per metre
    this.data.roads.forEach(({ points }, road) => {
      for (let i = Math.min(spacing, points.length) >> 1; i < points.length; i += spacing) {
        const name = this.roadName(road, i)
        const number = /^Route (\d+)$/.exec(name)?.[1]
        const text = element('span', number ? 'shield' : 'street', number ?? name)
        if (!number) {
          const [from, to] = [points[Math.max(0, i - 30)]!, points[Math.min(points.length - 1, i + 30)]!]
          const angle = Math.atan2(to[2] - from[2], to[0] - from[0])
          text.style.rotate = `${Math.abs(angle) > Math.PI / 2 ? angle + Math.PI : angle}rad` // never upside down
        }
        const [x, , z] = points[i]!
        L.marker(this.toLatLng(x, z), { icon: L.divIcon({ className: 'map-road', iconSize: [0, 0], html: text }), interactive: false, keyboard: false }).addTo(this.names)
      }
    })
  }

  /** All the ways of a kind as one line, or the map would slow down. */
  private createPaths(kind: PathKind): L.LayerGroup {
    const { color, width, dash } = mapSettings.paths[kind]
    const lines = this.data.paths.filter((path) => path.kind === kind).map(({ points }) => points.map(([x, z]) => this.toLatLng(x, z)))
    const draw = (style: L.PolylineOptions) => L.polyline(lines, { pane: 'paths', interactive: false, ...style })
    return L.layerGroup([
      ...(kind === 'road' ? [draw({ color: mapSettings.roads.street.edge, weight: width + 1 })] : []),
      draw({ color, weight: width, dashArray: dash }),
    ])
  }

  private createPowerLines(): L.LayerGroup {
    const { color, width, pylon } = mapSettings.power
    const { pylons, spans } = this.data.sights
    const spots = pylons.map(({ at: [x, z] }) => this.toLatLng(x, z))
    const style = { pane: 'paths', interactive: false, color }
    return L.layerGroup([
      L.polyline(spans.map(([from, to]) => [spots[from]!, spots[to]!]), { ...style, weight: width }),
      ...spots.map((spot) => L.circleMarker(spot, { ...style, radius: pylon, weight: 1, fillColor: '#ffffff', fillOpacity: 1 })),
    ])
  }

  private createBuildings(): L.LayerGroup {
    const outlines = this.data.buildings.map(({ outline }) => [outline.map(([x, z]) => this.toLatLng(x, z))])
    return L.layerGroup([L.polygon(outlines, { pane: 'buildings', color: '#c9ccd3', weight: 1, fillColor: '#e3e5ea', fillOpacity: 1, interactive: false })])
  }

  /** The game seen from the sky, cut in tiles. */
  private createSky(): L.GridLayer {
    const queue = (job: { tile: HTMLCanvasElement; draw: () => boolean }) => this.waiting.push(job)
    const drawTile = (tile: HTMLCanvasElement, coords: L.Coords) => {
      const { tile: side } = mapSettings
      const corner = L.point(coords.x, coords.y).multiplyBy(side)
      const from = this.toMetres(this.map.unproject(corner, coords.z))
      const to = this.toMetres(this.map.unproject(corner.add([side, side]), coords.z))
      return this.drawFromSky(tile.getContext('2d')!, { left: from.x, right: to.x, top: from.z, bottom: to.z }, tile.width)
    }
    const Sky = L.GridLayer.extend({
      createTile(coords: L.Coords, done: L.DoneCallback) {
        const tile = document.createElement('canvas')
        tile.width = tile.height = mapSettings.tile * Math.min(window.devicePixelRatio, 2)
        queue({ tile, draw: () => {
          const isDrawn = drawTile(tile, coords)
          if (isDrawn) done(undefined, tile)
          return isDrawn
        } })
        return tile
      },
    }) as unknown as new (options: L.GridLayerOptions) => L.GridLayer
    return new Sky({ pane: 'sky', tileSize: mapSettings.tile, maxZoom: mapSettings.zoom.max, bounds: this.bounds, keepBuffer: 1, updateWhenZooming: false })
  }

  /** One tile at most every other frame, so that the map keeps moving. */
  private drawTiles(): void {
    cancelAnimationFrame(this.request)
    let isResting = false
    const next = () => {
      this.request = requestAnimationFrame(next)
      isResting = !isResting
      if (isResting) return
      this.waiting = this.waiting.filter(({ tile }) => tile.isConnected) // the others are out of view
      if (this.waiting[0]?.draw()) this.waiting.shift() // or once more: its scenery is still being built
    }
    next()
  }
}
