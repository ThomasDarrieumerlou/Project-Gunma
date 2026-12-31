// Named spots where a car can be sent: the stops of OpenStreetMap beside the roads, then the roads without any.
const REACH = 40 // furthest a stop can be from its road

/** `translations` gives a readable name to the stops that only have a local one. */
export function findPlaces(roads, requested, toMetres, translations = {}) {
  const found = new Map()
  for (const { roadside } of requested) {
    for (const stop of roadside.stops) {
      if (!stop.name || found.has(stop.name)) continue // often one stop per direction
      const spot = toMetres(stop)
      let best = { gap: REACH }
      roads.forEach(({ line }, road) =>
        line.forEach((p, index) => {
          const gap = Math.hypot(p.x - spot.x, p.z - spot.z)
          if (gap < best.gap) best = { gap, road, index }
        }),
      )
      if (best.road === undefined) continue
      const name = translations[stop.name] ?? stop.latinName ?? stop.name
      found.set(stop.name, { name, localName: name === stop.name ? null : stop.name, road: best.road, index: best.index })
    }
  }
  const places = [...found.values()]
  roads.forEach(({ line }, road) => {
    const { label } = requested[road]
    if (places.some((place) => place.road === road || place.name === label)) return
    places.push({ name: label, localName: null, road, index: line.length >> 1 })
  })
  return places
}
