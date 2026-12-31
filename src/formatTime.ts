/** 83.456 → "1:23.456" */
export function formatTime(seconds: number): string {
  const total = Math.round(seconds * 1000)
  const minutes = Math.floor(total / 60_000)
  const rest = ((total % 60_000) / 1000).toFixed(3).padStart(6, '0')
  return `${minutes}:${rest}`
}
