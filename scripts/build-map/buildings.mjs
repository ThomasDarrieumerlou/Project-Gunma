// Buildings: official outlines, completed by the floors that OpenStreetMap knows.
const SAME = 0.3 // metres between two ends of the same outline, cut by a tile
const SMALLEST = 8 // square metres
const FLOOR = 3
const CELL = 20

const area = (outline) =>
  outline.reduce((sum, p, i) => {
    const q = outline[(i + 1) % outline.length]
    return sum + (p.x * q.z - q.x * p.z) / 2
  }, 0)

export function isInside(outline, x, z) {
  let inside = false
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length]
    if (a.z > z !== b.z > z && x < a.x + ((z - a.z) / (b.z - a.z)) * (b.x - a.x)) inside = !inside
  })
  return inside
}

/** Joins the pieces end to end. What never closes is dropped. */
export function closeOutlines(pieces) {
  const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < SAME
  const open = pieces.map((piece) => ({ ...piece, points: [...piece.points] }))
  const closed = []
  const ends = new Map()
  const key = (p) => `${Math.round(p.x)},${Math.round(p.z)}`
  const around = (p) =>
    [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dz) => ends.get(`${Math.round(p.x) + dx},${Math.round(p.z) + dz}`) ?? []))
  const add = (piece) => {
    for (const p of [piece.points[0], piece.points.at(-1)]) ends.set(key(p), [...(ends.get(key(p)) ?? []), piece])
  }
  open.forEach(add)
  const used = new Set()
  for (const piece of open) {
    if (used.has(piece)) continue
    used.add(piece)
    const { points } = piece
    while (!(points.length > 3 && near(points[0], points.at(-1)))) {
      const end = points.at(-1)
      const next = around(end).find((p) => !used.has(p) && (near(p.points[0], end) || near(p.points.at(-1), end)))
      if (!next) break
      used.add(next)
      points.push(...(near(next.points[0], end) ? next.points : next.points.toReversed()).slice(1))
    }
    if (points.length > 3 && near(points[0], points.at(-1))) closed.push({ solid: piece.solid, outline: points.slice(0, -1) })
  }
  return closed
}

/** Floors are known for a few buildings only. The others follow their material and size. */
function guessFloors(solid, size) {
  if (solid) return size < 200 ? 3 : size < 800 ? 4 : 6
  return size < 40 ? 1 : 2
}

/** `lines` from the country's source, `known` from OpenStreetMap ({ outline, levels }), both in metres. */
export function findBuildings(lines, known) {
  const official = closeOutlines(lines)
  const centre = (outline) => ({
    x: outline.reduce((sum, p) => sum + p.x, 0) / outline.length,
    z: outline.reduce((sum, p) => sum + p.z, 0) / outline.length,
  })
  const boxes = official.map(({ outline }) => centre(outline))
  const missing = known.filter(({ outline }) => {
    const c = centre(outline)
    return !official.some((b, i) => Math.hypot(boxes[i].x - c.x, boxes[i].z - c.z) < 60 && (isInside(b.outline, c.x, c.z) || isInside(outline, boxes[i].x, boxes[i].z)))
  })
  const all = [...official, ...missing.map(({ outline }) => ({ solid: false, outline: outline.slice(0, -1) }))]
  return all.flatMap(({ solid, outline }) => {
    const size = area(outline)
    if (Math.abs(size) < SMALLEST) return []
    const c = centre(outline)
    const levels = known.find((k) => k.levels && isInside(k.outline, c.x, c.z))?.levels
    return [{ outline: size > 0 ? outline : outline.toReversed(), solid, floors: levels ?? guessFloors(solid, Math.abs(size)), isKnown: levels !== undefined }]
  }).map((building) => ({ ...building, height: building.floors * FLOOR }))
}

/** Tells whether a spot is inside one of the buildings. */
export function createBuiltTest(buildings) {
  const cells = new Map()
  for (const { outline } of buildings) {
    const xs = outline.map((p) => Math.floor(p.x / CELL))
    const zs = outline.map((p) => Math.floor(p.z / CELL))
    for (let c = Math.min(...xs); c <= Math.max(...xs); c++) {
      for (let r = Math.min(...zs); r <= Math.max(...zs); r++) cells.set(`${c},${r}`, [...(cells.get(`${c},${r}`) ?? []), outline])
    }
  }
  return (x, z) => (cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some((outline) => isInside(outline, x, z))
}
