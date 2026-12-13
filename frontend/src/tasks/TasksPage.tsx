import { useId } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import type { components } from '@alinha/api-client'
import { errorMessage, formatDate, useApiMutation, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { Badge, Button, Card, Segmented, EmptyState, ErrorState, PageHeader, Pager, SkeletonRows, buttonClass, usePaged, usePaneMode, useToast } from '@alinha/ui'
import { PaneMore } from '../shared/PaneMore'
import { ConsultantCard } from '../consultant/ConsultantCard'
import { TasksCalendar } from './TasksCalendar'
import { useCalendarItems } from './useCalendarItems'
import { MyDayCard } from './MyDayCard'
import { summarizeDay, todayInLisbon } from './myDay'

type Task = components['schemas']['Task']

const TITLE = 'As minhas tarefas'

/** A due date before today in Portugal (the date has no time: compared as YYYY-MM-DD). */
export function isOverdue(task: Pick<Task, 'status' | 'dueDate'>, today = todayInLisbon()) {
  return task.status === 'open' && task.dueDate != null && task.dueDate < today
}

/**
 * The button of a task says what to do (organization#40), from the kind of work the owning plugin named
 * (`<plugin>-<what>`). A kind not listed here keeps "Abrir".
 */
export function actionLabel(type: string): string {
  if (type === 'organization-failed-check') return 'Corrigir'
  if (type.startsWith('assessment-')) return 'Responder'
  if (type.startsWith('code-repository-') || type.startsWith('external-surface-') || type.endsWith('-connect')) return 'Ligar'
  if (type.startsWith('risk-assets-') || type.endsWith('-register')) return 'Registar'
  return 'Abrir'
}

const VIEW_PARAM = 'vista'
const CALENDAR_VIEW = 'calendario'

/** The signed-in member's tasks in this organization (organization#7): only their own, as a list or on a calendar. */
export function TasksPage() {
  const { user } = useHost()
  const [params, setParams] = useSearchParams()
  const calendar = params.get(VIEW_PARAM) === CALENDAR_VIEW
  const setCalendar = (on: boolean) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (on) next.set(VIEW_PARAM, CALENDAR_VIEW)
    else next.delete(VIEW_PARAM)
    return next
  }, { replace: true })
  // Greets the person, as in the prototype; without a session the page keeps its name.
  const title = user?.name ? `Olá, ${user.name.trim().split(/\s+/)[0]}` : TITLE
  // The whole list on purpose (no `?page=`): the day card, the counts and the calendar need every task, not one page.
  // The long list below stays light through its own client paging (TaskList).
  const tasks = useApiQuery<Task[]>(['organization', 'tasks', 'mine'], '/organization/tasks/mine')
  const today = todayInLisbon()
  const inPane = usePaneMode()
  const dates = useCalendarItems(tasks.data ?? [], today, calendar)

  if (tasks.isPending) {
    return (
      <>
        <PageHeader title={TITLE} />
        <SkeletonRows rows={4} label="A carregar as suas tarefas…" />
      </>
    )
  }
  if (tasks.isError) {
    return (
      <>
        <PageHeader title={TITLE} />
        <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />
      </>
    )
  }

  const open = tasks.data.filter((t) => t.status === 'open')
  const done = tasks.data.filter((t) => t.status === 'done')
  const subtitle = open.length === 1 ? '1 tarefa por fazer' : `${open.length} tarefas por fazer`

  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      {tasks.data.length > 0 && <MyDayCard day={summarizeDay(tasks.data)} />}
      <ViewSwitch calendar={calendar} onChange={setCalendar} />
      {calendar ? <TasksCalendar items={dates.items} loading={dates.isPending} today={today} /> : (
        <>
          {open.length === 0 ? (
            <EmptyState icon={<CheckCircle2 className="size-5" aria-hidden />} title="Não tem tarefas por fazer">
              Quando lhe atribuírem trabalho, como responder a perguntas da avaliação, aparece aqui.
            </EmptyState>
          ) : (
            <TaskList label="Por fazer" tasks={open} />
          )}
          {done.length > 0 && <TaskList label="Concluídas" tasks={done} />}
        </>
      )}
      {/* Analysts have no organization page: here they find who to call in an emergency (FR34). */}
      {!inPane && <ConsultantCard className="mt-8 max-w-md" />}
    </>
  )
}

/** List or calendar: the same work seen two ways. The choice is in the address (`?vista=calendario`), so it survives a reload. */
function ViewSwitch({ calendar, onChange }: { calendar: boolean; onChange: (calendar: boolean) => void }) {
  return (
    <div className="mt-6 max-w-full overflow-x-auto">
      <Segmented ariaLabel="Ver como" value={calendar ? 'calendar' : 'list'} onChange={(view) => onChange(view === 'calendar')}
        options={[{ value: 'list', label: 'Lista' }, { value: 'calendar', label: 'Calendário' }]} />
    </div>
  )
}

const TASKS_PAGE_SIZE = 10

function TaskList({ label, tasks }: { label: string; tasks: Task[] }) {
  const headingId = useId()
  const paged = usePaged(tasks, TASKS_PAGE_SIZE)
  const inPane = usePaneMode()
  // Beside the chat the open list needs no heading (the page is the list); only «Concluídas» is told apart.
  const showHeading = !inPane || tasks[0]?.status === 'done'
  return (
    <section aria-labelledby={headingId} className={inPane ? 'mt-4' : 'mt-6'}>
      <h2 id={headingId} className={showHeading ? (inPane ? 'section-title mb-2 text-[0.9375rem]' : 'section-title mb-3') : 'sr-only'}>{label}</h2>
      <ul className={inPane ? 'divide-y divide-line-soft rounded-[14px] border border-line-soft bg-paper' : 'space-y-3'}>
        {paged.shown.map((task) => <TaskItem key={task.id} task={task} />)}
      </ul>
      <Pager page={paged.page} pageSize={TASKS_PAGE_SIZE} total={paged.total} onPage={paged.setPage} className="mt-2 rounded-lg border" />
    </section>
  )
}

function TaskItem({ task }: { task: Task }) {
  const overdue = isOverdue(task)
  const toast = useToast()
  // "Marcar como feita" (organization#40): for work the platform cannot see being done, or done elsewhere.
  const complete = useApiMutation<void, Task>({
    path: `/organization/tasks/${encodeURIComponent(task.id)}/complete`,
    invalidates: [['organization', 'tasks']],
    onSuccess: () => toast.show('Tarefa concluída.', 'success'),
    onError: (error) => toast.show(errorMessage(error), 'error'),
  })
  const inPane = usePaneMode()
  if (inPane) return <PaneTaskItem task={task} overdue={overdue} complete={complete} />
  return (
    <li>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {/* Named by the plugin that owns the work, so new kinds of work need no change here. */}
            <p className="text-xs text-muted">{task.typeLabel}</p>
            <p className="font-semibold break-words">{task.title}</p>
            <p className="mt-1 text-sm text-muted">
              {task.status === 'done'
                ? `Concluída a ${formatDate(task.completedAt)}`
                : task.dueDate ? `Prazo: ${formatDate(task.dueDate)}` : 'Sem prazo'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {overdue && <Badge tone="dark">Em atraso</Badge>}
            {task.status === 'open' && (
              <Button variant="ghost" loading={complete.isPending} onClick={() => complete.mutate(undefined)}
                aria-label={`Marcar como feita: ${task.title}`}>Marcar como feita</Button>
            )}
            {task.status === 'open' && task.link && (
              // `..` leaves this page's route: the link is relative to the client area (e.g. assessment/<id>).
              <Link to={`../${task.link}`} className={buttonClass({ variant: 'secondary' })}>
                {actionLabel(task.type)}<ArrowRight className="size-4" aria-hidden />
              </Link>
            )}
          </div>
        </div>
      </Card>
    </li>
  )
}

/**
 * A task beside the chat: title and status on the first line, one meta line («tipo · prazo») on the second, the
 * primary action as a small button and «Marcar como feita» folded behind «Mais».
 */
function PaneTaskItem({ task, overdue, complete }: {
  task: Task
  overdue: boolean
  complete: { isPending: boolean; mutate: (variables: undefined) => void }
}) {
  const open = task.status === 'open'
  const due = !open ? `Concluída a ${formatDate(task.completedAt)}` : task.dueDate ? `Prazo ${formatDate(task.dueDate)}` : 'Sem prazo'
  return (
    <li className="flex flex-col gap-1 px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-[0.875rem] font-semibold">{task.title}</p>
        {overdue && <Badge tone="dark">Em atraso</Badge>}
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[0.75rem] text-muted">{task.typeLabel} · {due}</p>
        {open && (
          <div className="flex shrink-0 items-center gap-1">
            {task.link && (
              <Link to={`../${task.link}`} className={buttonClass({ variant: 'secondary', size: 'sm' })}>
                {actionLabel(task.type)}<ArrowRight className="size-3.5" aria-hidden />
              </Link>
            )}
            <PaneMore summary="Mais" label={`Mais opções: ${task.title}`}>
              <Button variant="ghost" size="sm" loading={complete.isPending} onClick={() => complete.mutate(undefined)}
                aria-label={`Marcar como feita: ${task.title}`}>Marcar como feita</Button>
            </PaneMore>
          </div>
        )}
      </div>
    </li>
  )
}
