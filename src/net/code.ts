/** No 0, O, 1, I or L: a code is read aloud and typed. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
export const CODE_LENGTH = 6

export const createCode = (random = crypto.getRandomValues(new Uint32Array(CODE_LENGTH))): string => Array.from(random, (n) => LETTERS[n % LETTERS.length]).join('')
/** What was typed, as a code. Null when it cannot be one. */
export function readCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, '')
  return code.length === CODE_LENGTH && [...code].every((letter) => LETTERS.includes(letter)) ? code : null
}
