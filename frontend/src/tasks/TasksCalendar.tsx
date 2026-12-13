import { Link } from 'react-router'
import { ArrowRight } from 'lucide-react'
import type { CalendarItem } from '@alinha/plugin-sdk'
import { MonthCalendar, SkeletonRows, buttonClass, type CalendarEntry } from '@alinha/ui'

const KIND_LABEL: Record<CalendarItem['kind'], string> = { task: 'Tarefa', action: 'Ação do plano', renewal: 'Renovação' }

const entryOf = (item: CalendarItem): CalendarEntry => ({
  id: item.id,
  date: item.date,
  title: item.title,
  detail: `${KIND_LABEL[item.kind]} · ${item.context}`,
  tone: item.urgency,
  // `..` leaves this page's route: the link is relative to the area (e.g. `roadmap`, `assessment/<id>`).
  action: item.href ? <Link to={`../${item.href}`} className={buttonClass({ variant: 'secondary' })}>Abrir<ArrowRight className="size-4" aria-hidden /></Link> : undefined,
})

/** «As minhas tarefas» as a calendar: the month at a glance, and a day's work when the person picks it. */
export function TasksCalendar({ items, loading, today }: { items: readonly CalendarItem[]; loading: boolean; today: string }) {
  if (loading) return <SkeletonRows rows={5} label="A carregar o calendário…" />
  return <MonthCalendar entries={items.map(entryOf)} today={today} />
}
