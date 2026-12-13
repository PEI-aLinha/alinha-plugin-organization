import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { components } from '@alinha/api-client'
import { ApiError, type PluginHost } from '@alinha/plugin-sdk'
import { renderWithHost } from '../test/renderWithHost'
import { AssignedTasks } from './AssignedTasks'

type Task = components['schemas']['Task']

const ANA = 'sub-ana'
const task = (over: Partial<Task>): Task => ({
  id: crypto.randomUUID(), type: 'assessment-question', typeLabel: 'Pergunta da avaliação', reference: 'q1',
  title: 'Responder à pergunta sobre MFA', link: null, assigneeId: ANA, dueDate: '2099-12-05', status: 'open',
  assignedAt: '2026-11-20T10:00:00Z', completedAt: null, ...over,
})

type Handler = (path: string, init?: RequestInit) => unknown

function render(list: Task[], onWrite: Handler = () => list[0]) {
  const api = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/users/names') return { names: { [ANA]: { name: 'Ana Lopes', kind: 'person' } } }
    if (!init?.method) {
      const query = new URLSearchParams(path.split('?')[1])
      const page = Number(query.get('page') ?? 0)
      const pageSize = Number(query.get('pageSize') ?? 20)
      return { items: list.slice(page * pageSize, (page + 1) * pageSize), page, pageSize, total: list.length }
    }
    const answer = onWrite(path, init)
    if (answer instanceof Error) throw answer
    return answer
  }) as unknown as PluginHost['api'] & ReturnType<typeof vi.fn>
  renderWithHost(<AssignedTasks />, { host: { api }, toasts: true })
  return api
}

const table = () => screen.findByRole('table', { name: /Tarefas atribuídas/ })

describe('AssignedTasks (organization#39)', () => {
  it('reads the tasks one server page at a time', async () => {
    const many = Array.from({ length: 45 }, (_, i) => task({ title: `Tarefa ${String(i).padStart(2, '0')}` }))
    const api = render(many)

    expect(within(await table()).getAllByRole('row')).toHaveLength(21)
    expect(api).toHaveBeenCalledWith('/organization/tasks?page=0&pageSize=20', expect.anything())
    expect(screen.getByText('1–20 de 45')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Página seguinte' }))
    expect(await screen.findByText('21–40 de 45')).toBeInTheDocument()
    expect(api).toHaveBeenCalledWith('/organization/tasks?page=1&pageSize=20', expect.anything())
    expect(await within(await table()).findByText('Tarefa 20')).toBeInTheDocument()
  })

  it('lists every task with who has it and by when, and actions only on open ones', async () => {
    render([task({}), task({ title: 'Registar o servidor', status: 'done', completedAt: '2026-11-21T10:00:00Z' })])

    const [, open, done] = within(await table()).getAllByRole('row')
    expect(await within(open).findByText('Ana Lopes')).toBeInTheDocument()
    expect(within(open).getByText('05/12/2099')).toBeInTheDocument()
    expect(within(open).getByRole('button', { name: /^Lembrar/ })).toBeInTheDocument()
    expect(within(done).getByText('Concluída')).toBeInTheDocument()
    expect(within(done).queryByRole('button')).not.toBeInTheDocument()
  })

  it('reminds the assignee and says so, or says why not', async () => {
    let calls = 0
    const api = render([task({})], () => (++calls === 1 ? task({}) : new ApiError(409, 'x', undefined, {
      code: 'TASK_REMINDED_RECENTLY', detail: 'Já lembrou esta pessoa hoje. Pode voltar a lembrar amanhã.',
    })))
    const remind = async () => fireEvent.click(within(await table()).getByRole('button', { name: /^Lembrar/ }))

    await remind()
    expect(await screen.findByText(/Enviámos um lembrete a/)).toBeInTheDocument()
    await remind()
    expect(await screen.findByText('Já lembrou esta pessoa hoje. Pode voltar a lembrar amanhã.')).toBeInTheDocument()
    const posts = api.mock.calls.filter(([path, init]) => path !== '/users/names' && (init as RequestInit | undefined)?.method === 'POST')
    expect(posts[0][0]).toMatch(/\/organization\/tasks\/.+\/remind$/)
    expect((posts[0][1] as RequestInit).body).toBeUndefined()
  })

  it('gives a new due date, or none', async () => {
    const t = task({})
    const api = render([t])

    fireEvent.click(within(await table()).getByRole('button', { name: /^Mudar o prazo/ }))
    const dialog = screen.getByRole('dialog', { name: 'Mudar o prazo' })
    fireEvent.change(within(dialog).getByLabelText(/Novo prazo/), { target: { value: '' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar prazo' }))

    await waitFor(() => expect(api).toHaveBeenCalledWith(`/organization/tasks/${t.id}`, expect.objectContaining({
      method: 'PATCH', body: JSON.stringify({ dueDate: null }),
    })))
  })

  it('cancels a task after confirming', async () => {
    const t = task({})
    const api = render([t], () => undefined)

    fireEvent.click(within(await table()).getByRole('button', { name: /^Cancelar:/ }))
    const dialog = screen.getByRole('dialog', { name: 'Cancelar a tarefa?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar tarefa' }))

    await waitFor(() => expect(api).toHaveBeenCalledWith(`/organization/tasks/${t.id}`, expect.objectContaining({ method: 'DELETE' })))
  })

  it('says when nothing was assigned yet', async () => {
    render([])

    expect(await screen.findByRole('heading', { name: 'Ainda não atribuiu tarefas' })).toBeInTheDocument()
    expect(screen.getByText(/«Atribuir perguntas»/)).toBeInTheDocument()
  })
})
