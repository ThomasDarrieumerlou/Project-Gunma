// What there is to see around the roads: viewpoints, baths, shrines, shops... Only for the map of the game.
const REACH = 400 // metres from a road
const SAME = 30 // metres: often drawn both as a point and as a building

/** Kind of each OpenStreetMap feature, the first match wins. */
const KINDS = [
  ['ropeway', (t) => t.aerialway === 'station'],
  ['viewpoint', (t) => t.tourism === 'viewpoint'],
  ['bath', (t) => t.amenity === 'public_bath' || t.natural === 'hot_spring'],
  ['shrine', (t) => t.amenity === 'place_of_worship' || t.historic === 'wayside_shrine'],
  ['info', (t) => t.tourism === 'information' && (t.information === 'office' || t.information === 'visitor_centre')],
  ['museum', (t) => t.tourism === 'museum'],
  ['sight', (t) => t.tourism === 'attraction' || (t.historic && t.name)],
  ['hotel', (t) => ['hotel', 'guest_house', 'hostel', 'camp_site'].includes(t.tourism)],
  ['food', (t) => ['restaurant', 'cafe', 'fast_food'].includes(t.amenity)],
  ['shop', (t) => t.shop === 'convenience'],
  ['fuel', (t) => t.amenity === 'fuel'],
  ['toilets', (t) => t.amenity === 'toilets'],
  ['park', (t) => t.leisure === 'park' && t.name],
  ['waterfall', (t) => t.waterway === 'waterfall'],
  ['peak', (t) => t.natural === 'peak' && t.name],
]

export const kindOf = (tags) => KINDS.find(([, is]) => is(tags))?.[0] ?? null

/** `found` come from osm.mjs, `translations` from the map file: readable names by local name. Gives { kind, name, localName, at, road, index }, with the closest road point. */
export function findLandmarks(roads, found, toMetres, translations = {}) {
  const landmarks = []
  for (const { tags, ...position } of found) {
    const kind = kindOf(tags)
    if (!kind) continue
    const { x, z } = toMetres(position)
    if (landmarks.some((l) => l.kind === kind && Math.hypot(l.at[0] - x, l.at[1] - z) < SAME)) continue
    let best = { gap: REACH }
    roads.forEach(({ line }, road) =>
      line.forEach((p, index) => {
        const gap = Math.hypot(p.x - x, p.z - z)
        if (gap < best.gap) best = { gap, road, index }
      }),
    )
    if (best.road === undefined) continue
    const name = translations[tags.name] ?? tags['name:en'] ?? tags.name ?? null
    landmarks.push({ kind, name, localName: tags.name && tags.name !== name ? tags.name : null, at: [x, z], road: best.road, index: best.index })
  }
  return landmarks
}
