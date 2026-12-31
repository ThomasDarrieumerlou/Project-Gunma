import { inflateRawSync } from 'node:zlib'

const [DIRECTORY_END, DEFLATED] = [0x06054b50, 8]

/** The first file of a zip archive whose name ends with `extension`. */
export function unzip(archive, extension) {
  let end = archive.length - 22
  while (end >= 0 && archive.readUInt32LE(end) !== DIRECTORY_END) end--
  if (end < 0) throw new Error('Not a zip archive')
  let entry = archive.readUInt32LE(end + 16)
  for (let left = archive.readUInt16LE(end + 10); left > 0; left--) {
    const [nameLength, extraLength, commentLength] = [28, 30, 32].map((at) => archive.readUInt16LE(entry + at))
    const name = archive.toString('latin1', entry + 46, entry + 46 + nameLength)
    if (name.endsWith(extension)) {
      const file = archive.readUInt32LE(entry + 42)
      const start = file + 30 + archive.readUInt16LE(file + 26) + archive.readUInt16LE(file + 28)
      const data = archive.subarray(start, start + archive.readUInt32LE(entry + 20))
      return archive.readUInt16LE(entry + 10) === DEFLATED ? inflateRawSync(data) : data
    }
    entry += 46 + nameLength + extraLength + commentLength
  }
  throw new Error(`No ${extension} file in this archive`)
}
