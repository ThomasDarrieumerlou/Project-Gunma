import { afterEach, expect, test, vi } from 'vitest'
import { readBest, saveBest } from './bestTimes'

afterEach(() => vi.unstubAllGlobals())

test('a modified car has its own records, and those of before are kept', () => {
  const saved = new Map([['project-gunma:best:haruna', '400']])
  vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) })
  expect(readBest('haruna', 'clear', 'light', false)).toBe(400)
  expect(readBest('haruna', 'clear', 'light', true)).toBeNull()
  saveBest('haruna', 'clear', 'light', true, 380)
  expect(readBest('haruna', 'clear', 'light', true)).toBe(380)
  expect(readBest('haruna', 'clear', 'light', false)).toBe(400)
})
