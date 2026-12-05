import { Link } from 'react-router'
import { CheckCircle2, ListTodo } from 'lucide-react'
import type { ApiResponse } from '@alinha/api-client'
import { errorMessage, formatDate, useApiMutation, useApiQuery } from '@alinha/plugin-sdk'
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, SkeletonRows, buttonClass, useToast } from '@alinha/ui'

type Task = ApiResponse<'/api/organization/tasks/mine'>[number]

const TITLE = 'As minhas tarefas'

/** A due date before today in Portugal (the date has no time: compared as YYYY-MM-DD). */
export function isOverdue(task: Pick<Task, 'status' | 'dueDate'>, today = todayInLisbon()) {
  return task.status === 'open' && task.dueDate != null && task.dueDate < today
}

function todayInLisbon() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date())
}

/** The signed-in member's tasks in this organization (organization#7): only their own. */
export function TasksPage() {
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
      <PageHeader title={TITLE} subtitle={subtitle} />
      {open.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="size-5" aria-hidden />} title="Não tem tarefas por fazer">
          Quando lhe atribuírem trabalho, como responder a perguntas da avaliação, aparece aqui.
        </EmptyState>
      ) : (
        <TaskList label="Por fazer" tasks={open} />
      )}
      {done.length > 0 && <TaskList label="Concluídas" tasks={done} />}
    </>
  )
}

function TaskList({ label, tasks }: { label: string; tasks: Task[] }) {
  return (
    <section aria-label={label} className="mt-6">
      <h2 className="mb-3 text-sm font-semibold">{label}</h2>
      <ul className="space-y-3">
        {tasks.map((task) => <TaskItem key={task.id} task={task} />)}
      </ul>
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
            <p className="font-medium break-words">{task.title}</p>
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
                <ListTodo className="size-4" aria-hidden />Abrir
              </Link>
            )}
          </div>
        </div>
      </Card>
    </li>
  )
}
