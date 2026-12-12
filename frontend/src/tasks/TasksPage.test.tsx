import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ApiResponse } from '@alinha/api-client'
import { ApiError, type PluginHost } from '@alinha/plugin-sdk'
import { renderWithHost } from '../test/renderWithHost'
import { TasksPage, actionLabel, isOverdue } from './TasksPage'
import { todayInLisbon } from './myDay'

type Task = ApiResponse<'/api/organization/tasks/mine'>[number]

const task = (overrides: Partial<Task>): Task => ({
  id: crypto.randomUUID(),
  type: 'assessment-question',
  typeLabel: 'Pergunta da avaliação',
  reference: 'q1',
  title: 'Responder à pergunta sobre cópias de segurança',
  link: 'assessment/a1/questions/q1',
  assigneeId: 'ana',
  dueDate: '2099-12-05',
  status: 'open',
  assignedAt: '2026-11-20T10:00:00Z',
  completedAt: null,
  ...overrides,
})

const renderPage = (api: PluginHost['api']) =>
  renderWithHost(<TasksPage />, { url: '/org/compagueda/tasks', host: { api }, toasts: true })

describe('TasksPage', () => {
  it('lists the open tasks with their due date and a link to the work, then the done ones', async () => {
    const api = vi.fn(async () => [
      task({ title: 'Responder à pergunta sobre cópias de segurança' }),
      task({ title: 'Registar o servidor de ficheiros', type: 'risk-assets-asset', typeLabel: 'Registo de ativo', dueDate: null, link: null }),
      task({ title: 'Responder à pergunta sobre MFA', status: 'done', completedAt: '2026-11-21T09:00:00Z' }),
    ]) as unknown as PluginHost['api']

    renderPage(api)

    const open = await screen.findByRole('region', { name: 'Por fazer' })
    expect(within(open).getAllByRole('listitem')).toHaveLength(2)
    expect(within(open).getByText('Pergunta da avaliação')).toBeInTheDocument()
    expect(within(open).getByText('Registo de ativo')).toBeInTheDocument()
    expect(within(open).getByText('Prazo: 05/12/2099')).toBeInTheDocument()
    expect(within(open).getByText('Sem prazo')).toBeInTheDocument()
    expect(within(open).getAllByRole('link', { name: /Responder/ })).toHaveLength(1)
    const done = screen.getByRole('region', { name: 'Concluídas' })
    expect(within(done).getByText('Responder à pergunta sobre MFA')).toBeInTheDocument()
    expect(within(done).queryByRole('link')).toBeNull()
    expect(screen.getByText('2 tarefas por fazer')).toBeInTheDocument()
    expect(api).toHaveBeenCalledWith('/organization/tasks/mine', expect.anything())
  })

  it('marks an open task as done and reloads the list (organization#40)', async () => {
    const open = task({ title: 'Ligar o GitHub' })
    let done = false
    const api = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        done = true
        return { ...open, status: 'done', completedAt: '2026-12-05T10:00:00Z' }
      }
      return [done ? { ...open, status: 'done', completedAt: '2026-12-05T10:00:00Z' } : open]
    }) as unknown as PluginHost['api']
    renderPage(api)

    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como feita: Ligar o GitHub' }))

    expect(await screen.findByText('Tarefa concluída.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('region', { name: 'Concluídas' })).toHaveTextContent('Ligar o GitHub'))
    expect(api).toHaveBeenCalledWith(`/organization/tasks/${open.id}/complete`, expect.objectContaining({ method: 'POST' }))
  })

  it('greets the person by first name and names each action by the kind of work (organization#40)', async () => {
    const api = vi.fn(async () => [
      task({ title: 'Pergunta sobre MFA' }),
      task({ title: 'Ligar o GitHub', type: 'code-repository-connect', typeLabel: 'Integração', link: 'integrations' }),
      task({ title: 'Registar o servidor', type: 'risk-assets-asset', typeLabel: 'Registo de ativo', link: 'assets' }),
      task({ title: 'Outra coisa', type: 'something-new', typeLabel: 'Outro', link: 'elsewhere' }),
    ]) as unknown as PluginHost['api']

    renderPage(api)

    expect(await screen.findByRole('heading', { level: 1, name: 'Olá, Rui' })).toBeInTheDocument()
    const open = screen.getByRole('region', { name: 'Por fazer' })
    expect(within(open).getByRole('heading', { level: 2, name: 'Por fazer' })).toHaveClass('section-title')
    expect(within(open).getAllByRole('link').map((l) => l.textContent)).toEqual(['Responder', 'Ligar', 'Registar', 'Abrir'])
  })

  it('keeps the page title when nobody is signed in', async () => {
    renderWithHost(<TasksPage />, { url: '/org/compagueda/tasks', host: { api: vi.fn(async () => []) as unknown as PluginHost['api'], user: null } })

    expect(await screen.findByRole('heading', { level: 1, name: 'As minhas tarefas' })).toBeInTheDocument()
  })

  it('marks an open task past its due date as overdue', async () => {
    const api = vi.fn(async () => [task({ dueDate: '2020-01-01' })]) as unknown as PluginHost['api']

    renderPage(api)

    expect(await screen.findByText('Em atraso')).toBeInTheDocument()
    expect(screen.getByText('1 tarefa por fazer')).toBeInTheDocument()
  })

  it('says so when there is nothing to do', async () => {
    const api = vi.fn(async () => []) as unknown as PluginHost['api']

    renderPage(api)

    expect(await screen.findByText('Não tem tarefas por fazer')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Concluídas' })).toBeNull()
  })

  it('pages a long list of open tasks, ten at a time', async () => {
    const api = vi.fn(async () => Array.from({ length: 23 }, (_, i) => task({ title: `Tarefa ${i + 1}` }))) as unknown as PluginHost['api']

    renderPage(api)

    const open = await screen.findByRole('region', { name: 'Por fazer' })
    expect(within(open).getAllByRole('listitem')).toHaveLength(10)
    expect(within(open).getByText('1–10 de 23')).toBeInTheDocument()
    fireEvent.click(within(open).getByRole('button', { name: 'Página seguinte' }))
    expect(within(open).getByText('11–20 de 23')).toBeInTheDocument()
    expect(within(open).getByText('Tarefa 11')).toBeInTheDocument()
  })

  it('opens with the day at a glance: progress, what is late and the next task', async () => {
    const api = vi.fn(async () => [
      task({ title: 'Atrasada', dueDate: '2020-01-02' }),
      task({ title: 'Mais tarde', dueDate: '2099-12-05' }),
      task({ title: 'Feita', status: 'done', completedAt: '2026-11-21T09:00:00Z' }),
    ]) as unknown as PluginHost['api']

    renderPage(api)

    const day = await screen.findByRole('region', { name: 'O seu dia' })
    expect(within(day).getByText('1 de 3 tarefas concluídas')).toBeInTheDocument()
    expect(within(day).getByText('1 em atraso')).toBeInTheDocument()
    expect(within(day).getByText(/Atrasada/)).toBeInTheDocument()
  })

  it('offers an AI explanation of the next task only to someone who may ask the assistant, and asks only on click', async () => {
    const api = vi.fn(async (path: string, init?: { method?: string }) => {
      if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
      if (path === '/assistant/conversations/c1/messages') {
        return { id: 'c1', messages: [{ role: 'assistant', text: 'Comece pela pergunta sobre **cópias**.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
      }
      if (path === '/assistant/conversations/c1') return undefined
      return [task({ title: 'Responder sobre cópias', dueDate: '2099-12-05' })]
    }) as unknown as PluginHost['api']

    renderWithHost(<TasksPage />, { url: '/org/compagueda/tasks', host: { api, can: () => true }, toasts: true })

    const button = await screen.findByRole('button', { name: 'Explicar com IA' })
    expect(api).not.toHaveBeenCalledWith('/assistant/conversations', expect.anything())
    fireEvent.click(button)
    expect(await screen.findByText(/Comece pela pergunta/)).toBeInTheDocument()
  })

  it('does not offer the AI explanation without permission to ask the assistant', async () => {
    const api = vi.fn(async () => [task({})]) as unknown as PluginHost['api']

    renderWithHost(<TasksPage />, { url: '/org/compagueda/tasks', host: { api, can: (resource: string) => resource !== 'conversation' }, toasts: true })

    await screen.findByRole('region', { name: 'O seu dia' })
    expect(screen.queryByRole('button', { name: 'Explicar com IA' })).toBeNull()
  })

  it('shows the error with a retry', async () => {
    const api = vi.fn(async () => { throw new ApiError(500, '/organization/tasks/mine') }) as unknown as PluginHost['api']

    renderPage(api)

    expect(await screen.findByRole('button', { name: /tentar/i })).toBeInTheDocument()
  })
})

describe('isOverdue', () => {
  it('only counts open tasks with a due date before today', () => {
    expect(isOverdue({ status: 'open', dueDate: '2026-11-24' }, '2026-11-25')).toBe(true)
    expect(isOverdue({ status: 'open', dueDate: '2026-11-25' }, '2026-11-25')).toBe(false)
    expect(isOverdue({ status: 'done', dueDate: '2026-11-24' }, '2026-11-25')).toBe(false)
    expect(isOverdue({ status: 'open', dueDate: null }, '2026-11-25')).toBe(false)
  })
})

describe('actionLabel', () => {
  it('says "Corrigir" for a failed check and "Responder" for a question', () => {
    expect(actionLabel('organization-failed-check')).toBe('Corrigir')
    expect(actionLabel('assessment-question')).toBe('Responder')
  })
})

describe('the calendar view', () => {
    const month = todayInLisbon().slice(0, 7)
    const analyst: PluginHost['can'] = () => false

    it('is the list until the person asks for the calendar, and reads no dates it does not show', async () => {
      const api = vi.fn(async () => [task({ title: 'Responder ao MFA', dueDate: `${month}-01` })]) as unknown as PluginHost['api']
      renderPage(api)

      expect(await screen.findByRole('region', { name: 'Por fazer' })).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: 'Lista' })).toBeChecked()
      expect(screen.queryByRole('grid')).toBeNull()
      expect(api).not.toHaveBeenCalledWith('/assessment/roadmaps', expect.anything())
    })

    it('shows the tasks on their day, takes the person to the work and goes back to the list', async () => {
      const api = vi.fn(async () => [task({ title: 'Responder ao MFA', dueDate: `${month}-01`, link: 'assessment/a1/questions/q1' })]) as unknown as PluginHost['api']
      renderPage(api)
      await screen.findByRole('region', { name: 'Por fazer' })

      fireEvent.click(screen.getByRole('radio', { name: 'Calendário' }))

      const grid = await screen.findByRole('grid')
      expect(within(grid).getByText('Responder ao MFA')).toBeInTheDocument()
      fireEvent.click(within(grid).getAllByRole('button', { name: /: 1 item/ })[0]!)
      expect(screen.getByRole('link', { name: 'Abrir' })).toHaveAttribute('href', expect.stringContaining('assessment/a1/questions/q1'))
      expect(screen.queryByRole('region', { name: 'Por fazer' })).toBeNull()

      fireEvent.click(screen.getByRole('radio', { name: 'Lista' }))
      expect(await screen.findByRole('region', { name: 'Por fazer' })).toBeInTheDocument()
    })

    it('opens on the calendar when the address says so', async () => {
      const api = vi.fn(async () => [task({ dueDate: `${month}-01` })]) as unknown as PluginHost['api']
      renderWithHost(<TasksPage />, { url: '/org/compagueda/tasks?vista=calendario', host: { api }, toasts: true })

      expect(await screen.findByRole('grid')).toBeInTheDocument()
      expect(screen.getByRole('radio', { name: 'Calendário' })).toBeChecked()
    })

    it('an analyst, who may read neither the plan nor the team\'s tasks, gets only their own tasks on it', async () => {
      const api = vi.fn(async () => [task({ title: 'Responder ao MFA', dueDate: `${month}-01` })]) as unknown as PluginHost['api']
      renderWithHost(<TasksPage />, { url: '/org/compagueda/tasks?vista=calendario', host: { api, can: analyst }, toasts: true })

      expect(await within(await screen.findByRole('grid')).findByText('Responder ao MFA')).toBeInTheDocument()
      const paths = (api as unknown as { mock: { calls: string[][] } }).mock.calls.map(([path]) => path)
      expect(paths.filter((p) => p !== '/organization/consultants')).toEqual(['/organization/tasks/mine'])
    })

    it('who manages the team sees its tasks and the validated plan\'s deadlines too', async () => {
      const api = vi.fn(async (path: string) => {
        if (path === '/organization/tasks/mine') return []
        if (path === '/organization/tasks') return [task({ title: 'Tarefa da equipa', dueDate: `${month}-02` })]
        if (path === '/assessment/roadmaps') return [{ framework: 'nis2', frameworkTitle: 'NIS2', validated: true }, { framework: 'gdpr', frameworkTitle: 'RGPD', validated: false }]
        if (path.startsWith('/assessment/roadmap?')) return { actions: [{ id: 'a1', title: 'Ativar o MFA', dueOn: `${month}-03`, status: 'todo' }] }
        return path === '/dashboard-reports/summary' ? { frameworks: [] } : []
      }) as unknown as PluginHost['api']
      renderWithHost(<TasksPage />, { url: '/org/compagueda/tasks?vista=calendario', host: { api, can: () => true }, toasts: true })

      const grid = await screen.findByRole('grid')
      expect(await within(grid).findByText('Tarefa da equipa')).toBeInTheDocument()
      expect(within(grid).getByText('Ativar o MFA')).toBeInTheDocument()
      const paths = (api as unknown as { mock: { calls: string[][] } }).mock.calls.map(([path]) => path)
      expect(paths.filter((p) => p.startsWith('/assessment/roadmap?'))).toEqual(['/assessment/roadmap?framework=nis2'])
    })
  })
