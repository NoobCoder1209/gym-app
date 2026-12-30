import type { DaySummary } from '../../core/history'

const short = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const long = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

const utc = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** "Tue 29 Dec". */
export const shortDay = (date: string) => short.format(utc(date)).replace(',', '')
/** "Tuesday 29 December". */
export const longDay = (date: string) => long.format(utc(date)).replace(',', '')

/** Right side of the card title: the session and how much of it got done, or the day type. */
export function trainingLine(s: DaySummary): string | null {
  if (s.session) return `${s.session.name} · ${s.session.done} of ${s.session.total} done`
  if (!s.dayType) return null
  return s.dayType === 'training' ? 'Training' : 'Rest'
}
