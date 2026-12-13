export interface DayTask {
  id: string
  status: 'open' | 'done'
  dueDate: string | null
  title: string
}

export interface MyDay<T extends DayTask> {
  total: number
  done: number
  overdue: number
  /** Open tasks due from today up to the same weekday next week (inclusive). */
  thisWeek: number
  /** The one to do first: the earliest date (overdue ones before the rest), without a date last. */
  next: T | null
}

const WEEK_DAYS = 7

/** Today in Portugal as YYYY-MM-DD: a due date has no time, so the dates are compared as text. */
export function todayInLisbon(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date())
}

function plusDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The analyst's day at a glance, from their own tasks: progress, what is late, what comes this week and what is next. */
export function summarizeDay<T extends DayTask>(tasks: readonly T[], today: string = todayInLisbon()): MyDay<T> {
  const open = tasks.filter((t) => t.status === 'open')
  const weekEnd = plusDays(today, WEEK_DAYS)
  const byDate = [...open].sort((a, b) => (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31'))
  return {
    total: tasks.length,
    done: tasks.length - open.length,
    overdue: open.filter((t) => t.dueDate !== null && t.dueDate < today).length,
    thisWeek: open.filter((t) => t.dueDate !== null && t.dueDate >= today && t.dueDate <= weekEnd).length,
    next: byDate[0] ?? null,
  }
}
