import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { components } from '@alinha/api-client'
import type { PluginHost } from '@alinha/plugin-sdk'
import { PaneModeContext } from '@alinha/ui'
import { renderWithHost } from './test/renderWithHost'
import { SCOPE_ANSWERED } from './test/scopeFixtures'
import { ScopePage } from './scope/ScopePage'
import { AssignedTasks } from './team/AssignedTasks'
import { TeamPage } from './team/TeamPage'
import { TasksPage } from './tasks/TasksPage'
import type { Member } from './team/types'

type Task = components['schemas']['Task']

/** The assistant opens these pages beside the chat: compact rows, one primary action, the rest behind a disclosure. */
const inPane = (ui: React.ReactNode) => <PaneModeContext.Provider value>{ui}</PaneModeContext.Provider>

const task = (over: Partial<Task>): Task => ({
  id: crypto.randomUUID(), type: 'assessment-question', typeLabel: 'Pergunta da avaliação', reference: 'q1',
  title: 'Política de Cibersegurança', link: 'assessment/a1/questions/q1', assigneeId: 'sub-ana', dueDate: '2020-01-01',
  status: 'open', assignedAt: '2026-11-20T10:00:00Z', completedAt: null, ...over,
})

const OFFICER: Member = { id: 'u-rui', name: 'Rui Santos', email: 'rui@compagueda.pt', role: 'responsible' }
const ANALYST: Member = { id: 'u-pedro', name: 'Pedro Almeida', email: 'pedro@compagueda.pt', role: 'analyst' }
const page = <T,>(items: T[]) => ({ items, page: 0, pageSize: 20, total: items.length })

describe('pages beside the chat', () => {
  it('lists the team as dense rows with Remover and the access review in one line', async () => {
    const api = vi.fn(async (path: string) => {
      if (path.startsWith('/organization/tasks')) return page([task({})])
      if (path === '/organization/access-review') return { lastReviewedAt: null, nextDueOn: null, due: true, members: null }
      if (path.startsWith('/organization/members')) return page([OFFICER, ANALYST])
      if (path === '/users/names') return { names: { 'sub-ana': { name: 'Ana Lopes', kind: 'person' } } }
      return []
    }) as unknown as PluginHost['api']
    renderWithHost(inPane(<TeamPage />), { toasts: true, host: { api, user: { id: OFFICER.id, name: 'Rui Santos', roles: ['responsible'] } } })

    const members = await screen.findByRole('list', { name: 'Membros da organização' })
    expect(within(members).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText('Ainda não confirmou quem tem acesso.')).toBeNull()
    expect(await screen.findByRole('button', { name: 'Confirmar acessos' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Tarefas atribuídas' })).toBeInTheDocument()
    expect(within(members).getAllByRole('button', { name: /^Remover/, hidden: true })).toHaveLength(1)
    expect(screen.getByLabelText('Opções de Pedro Almeida').closest('details')).not.toHaveAttribute('open')
  })

  it('folds the three task actions behind one «Ações» and shows «Nome · prazo» on one line', async () => {
    const api = vi.fn(async (path: string) =>
      path === '/users/names' ? { names: { 'sub-ana': { name: 'Ana Lopes', kind: 'person' } } } : page([task({})])) as unknown as PluginHost['api']
    renderWithHost(inPane(<AssignedTasks />), { toasts: true, host: { api } })

    const row = within(await screen.findByRole('list', { name: 'Tarefas atribuídas' })).getByRole('listitem')
    expect(await within(row).findByText('Ana Lopes · 01/01/2020')).toBeInTheDocument()
    expect(within(row).getByText('Em atraso')).toBeInTheDocument()
    expect(within(row).getAllByText('Ações')).toHaveLength(1)
    expect(row.querySelectorAll('details')).toHaveLength(1)
    expect(row.querySelector('details')).not.toHaveAttribute('open')
    fireEvent.click(within(row).getByText('Ações'))
    expect(within(row).getByRole('button', { name: /^Lembrar/ })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: /^Mudar o prazo/ })).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: /^Cancelar/ })).toBeInTheDocument()
  })

  it('shows «O seu dia» as one compact block and tasks with one primary action', async () => {
    const api = vi.fn(async () => [
      task({ title: 'Inventário de equipamentos' }),
      task({ title: 'Registar o servidor', dueDate: null, link: null, type: 'risk-assets-asset', typeLabel: 'Registo de ativo' }),
    ]) as unknown as PluginHost['api']
    renderWithHost(inPane(<TasksPage />), { url: '/org/x/tasks', toasts: true, host: { api } })

    expect(await screen.findByText('0 de 2 concluídas')).toBeInTheDocument()
    expect(screen.getByText(/A seguir:/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Explicar com IA' })).toBeNull()
    expect(screen.queryByText(/para esta semana/)).toBeNull()
    const open = screen.getByRole('region', { name: 'Por fazer' })
    expect(within(open).getByText('Em atraso', { selector: 'span' })).toBeInTheDocument()
    expect(within(open).getAllByRole('link', { name: /Responder/ })).toHaveLength(1)
    expect(within(open).getAllByText('Mais')).toHaveLength(2)
    expect(within(open).getByRole('button', { name: 'Marcar como feita: Inventário de equipamentos', hidden: true })).toBeInTheDocument()
  })

  it('compacts the scope: one block, laws as rows, the long text behind disclosures', async () => {
    const api = vi.fn(async () => SCOPE_ANSWERED) as unknown as PluginHost['api']
    renderWithHost(inPane(<ScopePage />), { toasts: true, host: { api } })

    const laws = await screen.findByRole('region', { name: 'Leis avaliadas' })
    expect(within(laws).getAllByRole('listitem').length).toBeGreaterThan(0)
    expect(screen.getByText('O que isto significa').closest('details')).not.toHaveAttribute('open')
    expect(screen.queryByText('Que leis se aplicam à empresa')).toBeNull()
    expect(screen.getByText(/Qualificação do CNCS/)).toBeInTheDocument()
  })
})
