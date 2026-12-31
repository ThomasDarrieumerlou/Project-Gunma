import type { Direction } from './PadReader'

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

const CONTROLS = 'button:enabled, select:enabled, input[type=checkbox]:enabled'
const ASIDE = 3 // a control straight ahead comes before a closer one on the side

/** Index of the next box in a direction, or -1. */
export function nextBox(from: Box, boxes: readonly Box[], direction: Direction): number {
  const isAcross = direction === 'left' || direction === 'right'
  const sign = direction === 'left' || direction === 'up' ? -1 : 1
  const spanOf = ({ left, right, top, bottom }: Box) => (isAcross ? { near: [left, right], side: [top, bottom] } : { near: [top, bottom], side: [left, right] }) as { near: [number, number]; side: [number, number] }
  const middle = ([a, b]: [number, number]) => (a + b) / 2
  const own = spanOf(from)
  let [best, least] = [-1, Infinity]
  boxes.forEach((box, i) => {
    const { near, side } = spanOf(box)
    const ahead = (middle(near) - middle(own.near)) * sign
    const gap = sign > 0 ? near[0] - own.near[1] : own.near[0] - near[1]
    if (ahead <= 1 || gap < -Math.min(near[1] - near[0], own.near[1] - own.near[0]) / 2) return
    const aside = Math.max(0, side[0] - own.side[1], own.side[0] - side[1])
    const cost = Math.max(0, gap) + ASIDE * aside + 0.1 * Math.abs(middle(side) - middle(own.side))
    if (cost < least) [best, least] = [i, cost]
  })
  return best
}

/** Only what is on top: a drawer hides what is under it. */
const scope = (): ParentNode => [...document.querySelectorAll('[data-pad-scope]')].at(-1) ?? document
const controls = () => [...scope().querySelectorAll<HTMLElement>(CONTROLS)].filter((element) => element.checkVisibility())

export function moveFocus(direction: Direction): void {
  const all = controls()
  const { activeElement } = document
  const isInside = all.includes(activeElement as HTMLElement)
  const first = scope().querySelector<HTMLElement>('[data-pad-first]') ?? all[0]
  const next = isInside ? all[nextBox(activeElement!.getBoundingClientRect(), all.map((element) => element.getBoundingClientRect()), direction)] : first
  next?.focus()
  next?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** Presses what holds the focus. False when nothing does. */
export function activateFocus(): boolean {
  const { activeElement } = document
  if (!controls().includes(activeElement as HTMLElement)) return false
  if (activeElement instanceof HTMLSelectElement) {
    activeElement.selectedIndex = (activeElement.selectedIndex + 1) % activeElement.options.length // no page can open its list
    activeElement.dispatchEvent(new Event('change', { bubbles: true }))
  } else (activeElement as HTMLElement).click()
  return true
}

/** The way back of what is on top. False when it has none. */
export function goBack(): boolean {
  const button = scope().querySelector<HTMLElement>('[data-pad-back]')
  button?.click()
  return !!button
}
