import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, type PluginHost } from '@alinha/plugin-sdk'
import { renderWithHost } from '../test/renderWithHost'
import { TeamPage } from './TeamPage'
import { invitationLink, type Invitation, type Member } from './types'

const OFFICER: Member = { id: 'u-rui', name: 'Rui Santos', email: 'rui@compagueda.pt', role: 'responsible' }
const ANALYST: Member = { id: 'u-pedro', name: 'Pedro Almeida', email: 'pedro@compagueda.pt', role: 'analyst' }
const PENDING: Invitation = {
  id: 'inv-1', email: 'ana@compagueda.pt', createdAt: '2026-11-20T10:00:00Z', expiresAt: '2026-11-27T10:00:00Z', expired: false,
}

type Call = { path: string; init?: RequestInit }

/** What the backend answers for `?page=&pageSize=`: a page object, in the same order as the list. */
function serverPage<T>(list: T[], path: string) {
  const query = new URLSearchParams(path.split('?')[1])
  const page = Number(query.get('page') ?? 0)
  const pageSize = Number(query.get('pageSize') ?? 20)
  return { items: list.slice(page * pageSize, (page + 1) * pageSize), page, pageSize, total: list.length }
}

function fakeApi(members: Member[], invitations: Invitation[], onWrite?: (call: Call) => unknown) {
  const calls: Call[] = []
  const api = vi.fn(async (path: string, init?: RequestInit) => {
    calls.push({ path, init })
    if (!init?.method) {
      if (path.startsWith('/organization/tasks')) return { items: [], page: 0, pageSize: 20, total: 0 }
      if (path === '/organization/access-review') return { lastReviewedAt: null, nextDueOn: null, due: true, members: null }
      if (path.startsWith('/organization/members')) return serverPage(members, path)
      return invitations
    }
    return onWrite?.({ path, init })
  }) as unknown as PluginHost['api']
  return { api, calls }
}

const renderPage = (api: PluginHost['api'], can: PluginHost['can'] = () => true) =>
  renderWithHost(<TeamPage />, { host: { api, can, user: { id: OFFICER.id, name: OFFICER.name!, roles: ['responsible'] } }, toasts: true })

describe('TeamPage', () => {
  it('reads the members one server page at a time and pages with the arrows', async () => {
    const many: Member[] = Array.from({ length: 45 }, (_, i) => ({ id: `u-${i}`, name: `Pessoa ${String(i).padStart(2, '0')}`, email: `p${i}@x.pt`, role: 'analyst' as const }))
    const { api, calls } = fakeApi(many, [])
    renderPage(api)

    const table = await screen.findByRole('table', { name: /Membros da organização/ })
    expect(within(table).getAllByRole('row')).toHaveLength(21)
    expect(calls.some((c) => c.path === '/organization/members?page=0&pageSize=20')).toBe(true)
    expect(screen.getByText('1–20 de 45')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Página seguinte' }))
    expect(await screen.findByText('21–40 de 45')).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/organization/members?page=1&pageSize=20')).toBe(true)
    expect(within(screen.getByRole('table', { name: /Membros da organização/ })).getByText('Pessoa 20')).toBeInTheDocument()
  })

  it('does not say there are no analysts while members are on other pages', async () => {
    const officers: Member[] = Array.from({ length: 25 }, (_, i) => ({ id: `r-${i}`, name: `Resp ${i}`, email: `r${i}@x.pt`, role: 'responsible' as const }))
    renderPage(fakeApi(officers, []).api)

    await screen.findByRole('table', { name: /Membros da organização/ })
    expect(screen.queryByText('Ainda sem analistas')).not.toBeInTheDocument()
  })

  it('shows the members as a table with initials, role and status, and marks the person signed in (organization#42)', async () => {
    renderPage(fakeApi([OFFICER, ANALYST], []).api)

    const table = await screen.findByRole('table', { name: /Membros da organização/ })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Pessoa', 'Papel', 'Estado', ''])
    const [, officer, analyst] = within(table).getAllByRole('row')
    expect(officer).toHaveTextContent('Rui Santos (você)')
    expect(within(officer).getByText('RS')).toBeInTheDocument()
    expect(within(officer).getByText('Ativo')).toBeInTheDocument()
    expect(analyst).not.toHaveTextContent('(você)')
    expect(within(analyst).getByText('pedro@compagueda.pt')).toBeInTheDocument()
    expect(within(analyst).getByRole('button', { name: 'Remover Pedro Almeida' })).toBeInTheDocument()
    expect(within(officer).queryByRole('button')).not.toBeInTheDocument()
  })

  it('lists the members with their role and the pending invitations', async () => {
    renderPage(fakeApi([OFFICER, ANALYST], [PENDING]).api)

    const members = await screen.findByRole('table', { name: /Membros da organização/ })
    expect(within(members).getByText('Rui Santos')).toBeInTheDocument()
    expect(within(members).getByText('Responsável designado')).toBeInTheDocument()
    expect(within(members).getByText('Analista')).toBeInTheDocument()
    const pending = screen.getByRole('list', { name: 'Convites pendentes' })
    expect(within(pending).getByText('ana@compagueda.pt')).toBeInTheDocument()
    expect(within(pending).getByText(/Válido até/)).toBeInTheDocument()
  })

  it('leads to the assessment to hand questions to the analysts', async () => {
    renderWithHost(<TeamPage />, { url: '/org/comp-agueda/team', toasts: true, host: { api: fakeApi([OFFICER, ANALYST], []).api } })

    expect(await screen.findByRole('link', { name: 'Atribuir perguntas' })).toHaveAttribute('href', '/org/comp-agueda/assessment?delegate=1')
  })

  it.each<[string, Member[], PluginHost['can']]>([
    ['there is no analyst yet', [OFFICER], () => true],
    ['the person cannot delegate', [OFFICER, ANALYST], (_resource, action) => action !== 'delegate'],
  ])('offers no way to hand out questions when %s', async (_case, members, can) => {
    renderPage(fakeApi(members, []).api, can)

    await screen.findByRole('table', { name: /Membros da organização/ })
    expect(screen.queryByRole('link', { name: 'Atribuir perguntas' })).not.toBeInTheDocument()
  })

  it('never offers to remove the Designated Officer', async () => {
    renderPage(fakeApi([OFFICER, ANALYST], []).api)

    const table = await screen.findByRole('table', { name: /Membros da organização/ })
    expect(within(table).getByRole('button', { name: 'Remover Pedro Almeida' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remover Rui Santos' })).not.toBeInTheDocument()
  })

  it('shows an empty state when there are no analysts yet', async () => {
    renderPage(fakeApi([OFFICER], []).api)

    expect(await screen.findByText('Ainda sem analistas')).toBeInTheDocument()
  })

  it('invites an analyst and shows the link to send, with the secret in the fragment', async () => {
    const { api, calls } = fakeApi([OFFICER], [], () => ({
      id: 'inv-2', email: 'ana@compagueda.pt', createdAt: '2026-11-26T10:00:00Z', expiresAt: '2026-12-03T10:00:00Z', token: 'segredo-123',
    }))
    renderPage(api)

    fireEvent.click(await screen.findByRole('button', { name: 'Convidar analista' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@compagueda.pt' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }))

    expect(await screen.findByText('Convite enviado')).toBeInTheDocument()
    expect(await screen.findByText('Convite enviado para ana@compagueda.pt.')).toBeInTheDocument()
    expect(screen.getByText(/Enviámos o convite por email para ana@compagueda.pt/)).toBeInTheDocument()
    expect(screen.getByLabelText('Link do convite')).toHaveValue(invitationLink('segredo-123'))
    expect(invitationLink('segredo-123', 'https://alinha.pt')).toBe('https://alinha.pt/onboarding/invitation#segredo-123')
    const post = calls.find((c) => c.init?.method === 'POST')!
    expect(post.path).toBe('/organization/invitations')
    expect(JSON.parse(post.init!.body as string)).toEqual({ email: 'ana@compagueda.pt' })
  })

  it('asks for the email before sending anything', async () => {
    const { api, calls } = fakeApi([OFFICER], [])
    renderPage(api)

    fireEvent.click(await screen.findByRole('button', { name: 'Convidar analista' }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }))

    expect(await screen.findByText('Indique o email do analista.')).toBeInTheDocument()
    expect(calls.some((c) => c.init?.method === 'POST')).toBe(false)
  })

  it('shows the server field error next to the email', async () => {
    const { api } = fakeApi([OFFICER], [], () => {
      throw new ApiError(422, '/organization/invitations', undefined, {
        code: 'INVALID_EMAIL', detail: 'Há dados por corrigir.',
        errors: [{ field: 'email', message: 'Este email não parece válido. Exemplo: nome@empresa.pt' }],
      })
    })
    renderPage(api)

    fireEvent.click(await screen.findByRole('button', { name: 'Convidar analista' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }))

    expect(await screen.findByText('Este email não parece válido. Exemplo: nome@empresa.pt')).toBeInTheDocument()
  })

  it('says in the form why an email that already has an organization cannot be invited', async () => {
    const detail = 'Este email já tem uma conta no aLinha ligada a outra organização, por isso não pode aceitar convites. Use outro email.'
    const { api } = fakeApi([OFFICER], [], () => {
      throw new ApiError(409, '/organization/invitations', undefined, { code: 'INVITEE_HAS_ORGANIZATION', detail })
    })
    renderPage(api)

    fireEvent.click(await screen.findByRole('button', { name: 'Convidar analista' }))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'rita@outra.pt' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar convite' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
    expect(screen.queryByLabelText('Link do convite')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Criar convite' })).toBeInTheDocument()
  })

  it('removes an analyst after confirming', async () => {
    const { api, calls } = fakeApi([OFFICER, ANALYST], [], () => undefined)
    renderPage(api)

    fireEvent.click(within(await screen.findByRole('table', { name: /Membros da organização/ })).getByRole('button', { name: 'Remover Pedro Almeida' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remover da equipa' }))

    await waitFor(() => expect(calls.some((c) => c.init?.method === 'DELETE')).toBe(true))
    expect(calls.find((c) => c.init?.method === 'DELETE')!.path).toBe('/organization/members/u-pedro')
    expect(await screen.findByText('Pessoa removida da equipa.')).toBeInTheDocument()
  })

  it('cancels a pending invitation after confirming', async () => {
    const { api, calls } = fakeApi([OFFICER], [PENDING], () => undefined)
    renderPage(api)

    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar o convite a ana@compagueda.pt' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar convite' }))

    await waitFor(() => expect(calls.find((c) => c.init?.method === 'DELETE')?.path).toBe('/organization/invitations/inv-1'))
    expect(await screen.findByText('Convite cancelado.')).toBeInTheDocument()
  })

  it('offers no changes without member:manage', async () => {
    renderPage(fakeApi([OFFICER, ANALYST], [PENDING]).api, (resource, action) => !(resource === 'member' && action === 'manage'))

    await screen.findByRole('table', { name: /Membros da organização/ })
    expect(screen.queryByRole('button', { name: 'Convidar analista' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Remover/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cancelar o convite/ })).not.toBeInTheDocument()
  })

  describe('AI questions', () => {
    const REPLY = { id: 'c1', messages: [{ role: 'assistant', text: 'Reveja o convite por aceitar.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
    const withAssistant = () => {
      const { api: base } = fakeApi([OFFICER, ANALYST], [PENDING])
      return vi.fn(async (path: string, init?: RequestInit) => {
        if (path === '/assistant/conversations' && init?.method === 'POST') return { id: 'c1', messages: [] }
        if (path === '/assistant/conversations/c1/messages') return REPLY
        return base(path, init)
      }) as unknown as PluginHost['api'] & ReturnType<typeof vi.fn>
    }

    it('sends the question clicked to the assistant', async () => {
      const api = withAssistant()
      renderPage(api)

      fireEvent.click(await screen.findByRole('button', { name: 'Rever a equipa com IA' }))

      expect(await screen.findByText('Reveja o convite por aceitar.')).toBeInTheDocument()
      const [, init] = api.mock.calls.find(([path]) => path === '/assistant/conversations/c1/messages')!
      expect(JSON.parse((init as RequestInit).body as string).text).toMatch(/convites por aceitar/)
    })

    it('does not offer it to someone who may not use the assistant', async () => {
      renderPage(withAssistant(), (resource) => resource !== 'conversation')

      await screen.findByRole('table', { name: /Membros da organização/ })
      expect(screen.queryByRole('button', { name: 'Rever a equipa com IA' })).not.toBeInTheDocument()
    })
  })
})
