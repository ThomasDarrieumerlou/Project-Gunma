// The game was called Haruna Descent: what was saved under that name goes to the new one. Imported before anything that reads a save.
const [OLD, NEW] = ['haruna-descent:', 'project-gunma:']

export function moveSaves(storage: Storage): void {
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)!).filter((key) => key.startsWith(OLD))
  for (const key of keys) {
    const name = NEW + key.slice(OLD.length)
    if (storage.getItem(name) === null) storage.setItem(name, storage.getItem(key)!)
    storage.removeItem(key)
  }
}

try {
  moveSaves(localStorage)
} catch {
  // No storage in this browser, or in the tests: nothing to move.
}
