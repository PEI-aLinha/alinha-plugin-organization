import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import type { components } from '@alinha/api-client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { errorMessage, formatDate, useApiMutation, useHost, useUserNames } from '@alinha/plugin-sdk'
import { Badge, Button, DataTable, EmptyState, ErrorState, Field, Modal, Pager, SkeletonRows, TextInput, usePaneMode, useToast, type ColumnDef } from '@alinha/ui'
import { PaneMore } from '../shared/PaneMore'
import { useServerPage } from '../shared/paging'
import { isOverdue } from '../tasks/TasksPage'

type Task = components['schemas']['Task']

export const TASKS_KEY = ['organization', 'tasks'] as const
const TASKS_PAGE_SIZE = 20

type Editing = { kind: 'due'; task: Task } | { kind: 'cancel'; task: Task }

/**
 * "Tarefas atribuídas" on the team page (organization#39): every task of the organization, who has it and by when,
 * with Lembrar, Mudar prazo and Cancelar on the open ones. Tasks are given by the plugin that owns the work (an
 * assessment question, an asset, an integration); here the Designated Officer follows them up.
 */
export function AssignedTasks() {
  // Only a table: one server page at a time, and names are looked up for the people on that page only.
  const { query: tasks, data: tasksPage, page, setPage } = useServerPage<Task>([...TASKS_KEY, 'all'], '/organization/tasks', TASKS_PAGE_SIZE)
  const { nameOf } = useUserNames(tasksPage?.items.map((t) => t.assigneeId) ?? [])
  const [editing, setEditing] = useState<Editing | null>(null)
  const inPane = usePaneMode()
  const toast = useToast()
  const { api } = useHost()
  const queryClient = useQueryClient()
  // The task id goes in the path only: the reminder has no body.
  const remind = useMutation<Task, Error, string>({
    mutationFn: (id) => api<Task>(`/organization/tasks/${encodeURIComponent(id)}/remind`, { method: 'POST' }),
    onSuccess: async (task) => {
      await queryClient.invalidateQueries({ queryKey: [...TASKS_KEY] })
      toast.show(`Enviámos um lembrete a ${nameOf(task.assigneeId)}.`, 'success')
    },
    onError: (error) => toast.show(errorMessage(error), 'error'),
  })

  const columns: ColumnDef<Task>[] = [
    {
      id: 'task', header: 'Tarefa', enableSorting: false,
      cell: ({ row }) => (
        <span className="flex min-w-0 flex-col">
          <span className="text-[0.75rem] text-muted">{row.original.typeLabel}</span>
          <span className="font-semibold text-ink">{row.original.title}</span>
        </span>
      ),
    },
    { id: 'who', header: 'Pessoa', enableSorting: false, meta: { width: 180 }, cell: ({ row }) => nameOf(row.original.assigneeId) },
    { id: 'due', header: 'Prazo', enableSorting: false, meta: { width: 150 }, cell: ({ row }) => <Due task={row.original} /> },
    {
      id: 'actions', header: '', enableSorting: false, meta: { width: 280 },
      cell: ({ row }) => <Actions task={row.original} onRemind={(t) => remind.mutate(t.id)} reminding={remind.isPending && remind.variables === row.original.id} onEdit={setEditing} />,
    },
  ]

  let body
  if (!tasksPage && tasks.isPending) body = <SkeletonRows rows={3} label="A carregar as tarefas…" />
  else if (tasks.isError || !tasksPage) body = <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />
  else if (tasksPage.total === 0) {
    body = (
      <EmptyState icon={<ClipboardList className="size-5" aria-hidden />} title="Ainda não atribuiu tarefas" headingLevel={3}>
        Atribua perguntas da avaliação a um analista com «Atribuir perguntas» ou a partir da própria pergunta. As tarefas aparecem aqui.
      </EmptyState>
    )
  } else {
    body = (
      <>
      {inPane ? (
        <ul role="list" aria-label="Tarefas atribuídas" className="divide-y divide-line-soft rounded-[14px] border border-line-soft bg-paper">
          {tasksPage.items.map((t) => (
            <PaneTaskRow key={t.id} task={t} who={nameOf(t.assigneeId)}
              onRemind={(x) => remind.mutate(x.id)} reminding={remind.isPending && remind.variables === t.id} onEdit={setEditing} />
          ))}
        </ul>
      ) : (
      <DataTable data={tasksPage.items} columns={columns} getRowId={(t) => t.id} caption="Tarefas atribuídas"
        renderCard={(t) => (
          <div className="flex flex-col gap-2">
            <span className="font-semibold">{t.title}</span>
            <span className="text-[0.8125rem] text-ink-soft">{nameOf(t.assigneeId)} · <Due task={t} /></span>
            <Actions task={t} onRemind={(x) => remind.mutate(x.id)} reminding={remind.isPending && remind.variables === t.id} onEdit={setEditing} />
          </div>
        )} />
      )}
      <Pager page={page} pageSize={TASKS_PAGE_SIZE} total={tasksPage.total} onPage={setPage} className="rounded-lg border" />
      </>
    )
  }

  return (
    <section aria-labelledby="team-tasks" className="mt-8 flex flex-col gap-3">
      <h2 id="team-tasks" className="section-title">Tarefas atribuídas</h2>
      {body}
      {editing?.kind === 'due' && <DueDateModal task={editing.task} onClose={() => setEditing(null)} />}
      {editing?.kind === 'cancel' && <CancelModal task={editing.task} who={nameOf(editing.task.assigneeId)} onClose={() => setEditing(null)} />}
    </section>
  )
}

/** A task beside the chat: title and status on the first line, «Nome · prazo» on the second, the actions behind «Ações». */
function PaneTaskRow({ task, who, onRemind, reminding, onEdit }: {
  task: Task
  who: string
  onRemind: (task: Task) => void
  reminding: boolean
  onEdit: (editing: Editing) => void
}) {
  const overdue = isOverdue(task)
  const due = task.status === 'done' ? 'Concluída' : task.dueDate ? formatDate(task.dueDate) : 'Sem prazo'
  return (
    <li className="flex flex-col gap-0.5 px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0 text-[0.875rem] font-semibold text-ink">{task.title}</span>
        {overdue && <Badge tone="dark">Em atraso</Badge>}
        {task.status === 'done' && <Badge tone="signal">Concluída</Badge>}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[0.75rem] text-muted">{who} · {due}</span>
        {task.status === 'open' && (
          <PaneMore summary="Ações" className="text-right">
            <Actions task={task} onRemind={onRemind} reminding={reminding} onEdit={onEdit} />
          </PaneMore>
        )}
      </div>
    </li>
  )
}

function Due({ task }: { task: Task }) {
  if (task.status === 'done') return <Badge tone="signal">Concluída</Badge>
  if (!task.dueDate) return <span className="text-muted">Sem prazo</span>
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {formatDate(task.dueDate)}
      {isOverdue(task) && <Badge tone="dark">Em atraso</Badge>}
    </span>
  )
}

function Actions({ task, onRemind, reminding, onEdit }: {
  task: Task
  onRemind: (task: Task) => void
  reminding: boolean
  onEdit: (editing: Editing) => void
}) {
  if (task.status !== 'open') return null
  return (
    <span className="flex flex-wrap justify-end gap-1.5">
      <Button variant="secondary" size="sm" loading={reminding} onClick={() => onRemind(task)} aria-label={`Lembrar: ${task.title}`}>Lembrar</Button>
      <Button variant="ghost" size="sm" onClick={() => onEdit({ kind: 'due', task })} aria-label={`Mudar o prazo: ${task.title}`}>Mudar prazo</Button>
      <Button variant="ghost" size="sm" onClick={() => onEdit({ kind: 'cancel', task })} aria-label={`Cancelar: ${task.title}`}>Cancelar</Button>
    </span>
  )
}

function DueDateModal({ task, onClose }: { task: Task; onClose: () => void }) {
  const [due, setDue] = useState(task.dueDate ?? '')
  const save = useApiMutation<{ dueDate: string | null }, Task>({
    method: 'PATCH',
    path: `/organization/tasks/${encodeURIComponent(task.id)}`,
    invalidates: [[...TASKS_KEY]],
    onSuccess: onClose,
  })
  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title="Mudar o prazo" description={task.title}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Voltar</Button>
        <Button loading={save.isPending} onClick={() => save.mutate({ dueDate: due || null })}>Guardar prazo</Button>
      </>}>
      <Field label="Novo prazo" optional hint="Deixe vazio para tirar o prazo. A pessoa recebe um aviso com a nova data.">
        {(p) => <TextInput id={p.id} type="date" aria-describedby={p.describedBy} value={due} onChange={(e) => setDue(e.target.value)} />}
      </Field>
      {save.isError && <p role="alert" className="mt-3 text-[0.8125rem] font-semibold text-danger">{errorMessage(save.error)}</p>}
    </Modal>
  )
}

function CancelModal({ task, who, onClose }: { task: Task; who: string; onClose: () => void }) {
  const cancel = useApiMutation<void, unknown>({
    method: 'DELETE',
    path: `/organization/tasks/${encodeURIComponent(task.id)}`,
    invalidates: [[...TASKS_KEY]],
    onSuccess: onClose,
  })
  return (
    <Modal open onOpenChange={(open) => !open && onClose()} title="Cancelar a tarefa?"
      description={`${who} deixa de ver «${task.title}» na lista de tarefas. O que já fez fica guardado.`}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Voltar</Button>
        <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(undefined)}>Cancelar tarefa</Button>
      </>}>
      {cancel.isError && <p role="alert" className="text-[0.8125rem] font-semibold text-danger">{errorMessage(cancel.error)}</p>}
    </Modal>
  )
}
