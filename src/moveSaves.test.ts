import { expect, test } from 'vitest'
import { moveSaves } from './moveSaves'

test('records and settings follow the new name of the game, without replacing newer ones', () => {
  const saved = new Map([['haruna-descent:best:haruna', '400'], ['haruna-descent:car', 'old'], ['project-gunma:car', 'new'], ['other', '1']])
  moveSaves({
    get length() { return saved.size },
    key: (i: number) => [...saved.keys()][i] ?? null,
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  } as Storage)
  expect(Object.fromEntries(saved)).toEqual({ 'project-gunma:best:haruna': '400', 'project-gunma:car': 'new', other: '1' })
})
