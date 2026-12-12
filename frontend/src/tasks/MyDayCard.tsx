import { useId } from 'react'
import { formatDate, useInlineAssistant, useHost } from '@alinha/plugin-sdk'
import { Badge, Card, InlineAi, ProgressBar } from '@alinha/ui'
import type { DayTask, MyDay } from './myDay'

/** Asked of the assistant; its tools `list_my_tasks` and `explain_assigned_question` give it the facts. */
const EXPLAIN_QUESTION =
  'Explica-me, em poucas frases e em linguagem simples, o que tenho de fazer a seguir nas minhas tarefas e porque é que isso importa para a segurança da organização.'

/**
 * "O seu dia": how far along the person is, what is late and what comes first, so the page opens with "what do I do
 * now" instead of a bare list. The AI explanation is the assistant's, labelled as such and never stored; nothing here
 * changes a task.
 */
export function MyDayCard<T extends DayTask>({ day }: { day: MyDay<T> }) {
  const headingId = useId()
  const { can } = useHost()
  const ai = useInlineAssistant()
  return (
    <section aria-labelledby={headingId} className="mb-6">
      <Card className="flex flex-col gap-3 p-5">
        <h2 id={headingId} className="section-title">O seu dia</h2>
        <div className="flex flex-col gap-1.5">
          <p className="text-[0.9375rem]">{day.done} de {day.total} tarefas concluídas</p>
          <ProgressBar value={day.done} max={day.total} label="Tarefas concluídas" />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-ink-soft">
          {day.overdue > 0 && <Badge tone="dark">{day.overdue} em atraso</Badge>}
          {day.thisWeek > 0 && <span>{day.thisWeek === 1 ? '1 para esta semana' : `${day.thisWeek} para esta semana`}</span>}
        </div>
        {day.next && (
          <p className="text-[0.9375rem]">
            <span className="text-muted">A seguir: </span>
            <span className="font-semibold">{day.next.title}</span>
            {day.next.dueDate && <span className="text-ink-soft"> · prazo {formatDate(day.next.dueDate)}</span>}
          </p>
        )}
        {day.next && can('conversation', 'write') && <InlineAi label="Explicar com IA" question={EXPLAIN_QUESTION} {...ai} />}
      </Card>
    </section>
  )
}
