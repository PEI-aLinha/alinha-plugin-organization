import { useId } from 'react'
import { Link } from 'react-router'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import type { ApiResponse } from '@alinha/api-client'
import { errorMessage, formatDate, useApiMutation, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Pager, SkeletonRows, buttonClass, usePaged, useToast } from '@alinha/ui'
import { ConsultantCard } from '../consultant/ConsultantCard'
import { MyDayCard } from './MyDayCard'
import { summarizeDay, todayInLisbon } from './myDay'

type Task = ApiResponse<'/api/organization/tasks/mine'>[number]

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

/** The signed-in member's tasks in this organization (organization#7): only their own. */
export function TasksPage() {
  const { user } = useHost()
  // Greets the person, as in the prototype; without a session the page keeps its name.
  const title = user?.name ? `Olá, ${user.name.trim().split(/\s+/)[0]}` : TITLE
  const tasks = useApiQuery<Task[]>(['organization', 'tasks', 'mine'], '/organization/tasks/mine')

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
      {open.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="size-5" aria-hidden />} title="Não tem tarefas por fazer">
          Quando lhe atribuírem trabalho, como responder a perguntas da avaliação, aparece aqui.
        </EmptyState>
      ) : (
        <TaskList label="Por fazer" tasks={open} />
      )}
      {done.length > 0 && <TaskList label="Concluídas" tasks={done} />}
      {/* Analysts have no organization page: here they find who to call in an emergency (FR34). */}
      <ConsultantCard className="mt-8 max-w-md" />
    </>
  )
}

const TASKS_PAGE_SIZE = 10

function TaskList({ label, tasks }: { label: string; tasks: Task[] }) {
  const headingId = useId()
  const paged = usePaged(tasks, TASKS_PAGE_SIZE)
  return (
    <section aria-labelledby={headingId} className="mt-6">
      <h2 id={headingId} className="section-title mb-3">{label}</h2>
      <ul className="space-y-3">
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
