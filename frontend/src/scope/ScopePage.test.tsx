import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, type PluginHost } from '@alinha/plugin-sdk'
import { renderWithHost } from '../test/renderWithHost'
import { SCOPE_ANSWERED, SCOPE_EMPTY, SCOPE_NOT_COVERED, SCOPE_OFFICIAL } from '../test/scopeFixtures'
import { MYCIBER_REMINDER, NIS2_MEANING } from './labels'
import { ScopePage } from './ScopePage'
import type { Scope } from './scopeForm'

const returning = (scope: Scope) => vi.fn(async () => scope) as unknown as PluginHost['api']

const renderPage = (api: PluginHost['api'], canEdit = true) =>
  renderWithHost(<ScopePage />, { toasts: true, host: { api, can: (_resource, action = 'read') => action === 'read' || canEdit } })

describe('ScopePage', () => {
  it('the assistant is opened without a control', async () => {
    const api = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/ai/assistant/ask' && init?.method === 'POST') {
        return {
          text: 'O RGPD aplica-se às empresas que tratam dados de pessoas.',
          sources: ['RGPD, art. 2.º, n.º 1'],
          notAnswered: false,
          aiGenerated: true,
          generatedAt: '2026-12-02T10:00:00Z',
          consultantEmail: null,
        }
      }
      return SCOPE_ANSWERED
    }) as unknown as PluginHost['api'] & ReturnType<typeof vi.fn>
    renderWithHost(<ScopePage />, { toasts: true, host: { api } })

    fireEvent.click(await screen.findByRole('button', { name: 'Perguntar ao assistente' }))
    fireEvent.change(screen.getByLabelText('A sua pergunta'), { target: { value: 'O RGPD aplica-se-me?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(api.mock.calls.map(([path]) => path)).toContain('/ai/assistant/ask'))
    const [, init] = api.mock.calls.find(([path]) => path === '/ai/assistant/ask')!
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ question: 'O RGPD aplica-se-me?' })
    expect(await screen.findByText(/O RGPD aplica-se às empresas/)).toBeInTheDocument()
  })

  it('does not offer the assistant to someone without assistant:ask', async () => {
    renderWithHost(<ScopePage />, {
      toasts: true,
      host: { api: returning(SCOPE_ANSWERED), can: (resource) => resource !== 'assistant' },
    })

    await screen.findByRole('region', { name: 'Entidade importante' })
    expect(screen.queryByRole('button', { name: 'Perguntar ao assistente' })).not.toBeInTheDocument()
  })

  it('shows the message the backend sent when the assistant fails', async () => {
    const unavailable = 'O assistente não está disponível de momento. Tente mais tarde ou pergunte ao seu consultor.'
    const api = vi.fn(async (path: string) => {
      if (path === '/ai/assistant/ask') throw new ApiError(503, path, undefined, { code: 'ASSISTANT_UNAVAILABLE', detail: unavailable })
      return SCOPE_ANSWERED
    }) as unknown as PluginHost['api']
    renderWithHost(<ScopePage />, { toasts: true, host: { api } })

    fireEvent.click(await screen.findByRole('button', { name: 'Perguntar ao assistente' }))
    fireEvent.change(screen.getByLabelText('A sua pergunta'), { target: { value: 'O RGPD aplica-se-me?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    expect(await screen.findByText(unavailable)).toBeInTheDocument()
  })

  it.each([
    [403, 'Não tem permissão para usar o assistente.'],
    [422, 'A pergunta não pode ser respondida com os dados desta página.'],
  ])('shows the detail the backend sent on a %i from the assistant', async (status, detail) => {
    // A 403 can happen mid-session (the role changed) and a 422 names a bad page context: both must reach the person,
    // not a generic "try again".
    const api = vi.fn(async (path: string) => {
      if (path === '/ai/assistant/ask') throw new ApiError(status, path, undefined, { code: 'PROBLEM', detail })
      return SCOPE_ANSWERED
    }) as unknown as PluginHost['api']
    renderWithHost(<ScopePage />, { toasts: true, host: { api } })

    fireEvent.click(await screen.findByRole('button', { name: 'Perguntar ao assistente' }))
    fireEvent.change(screen.getByLabelText('A sua pergunta'), { target: { value: 'O RGPD aplica-se-me?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    expect(await screen.findByText(detail)).toBeInTheDocument()
  })

  it('shows a loading state while the scope is on its way', () => {
    renderPage(vi.fn(() => new Promise<never>(() => {})) as PluginHost['api'])

    expect(screen.getByRole('status', { name: 'A carregar o âmbito regulatório…' })).toBeInTheDocument()
  })

  it('shows an empty state when the organization is not registered yet', async () => {
    renderPage(vi.fn(async () => {
      throw new ApiError(404, '/organization/scope', undefined, { code: 'ORGANIZATION_NOT_REGISTERED' })
    }) as PluginHost['api'])

    expect(await screen.findByText('Ainda sem dados da organização')).toBeInTheDocument()
  })

  it('shows an error with a retry for any other failure', async () => {
    renderPage(vi.fn(async () => { throw new ApiError(500, '/organization/scope') }) as PluginHost['api'])

    expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
  })

  it('shows the questions to an editor before any answer', async () => {
    renderPage(returning(SCOPE_EMPTY))

    expect(await screen.findByRole('heading', { name: 'Passo 1 de 4Atividades' })).toBeInTheDocument()
  })

  it('shows an empty state to a reader before any answer', async () => {
    renderPage(returning(SCOPE_EMPTY), false)

    expect(await screen.findByText('Ainda sem respostas')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '1. O que a empresa faz' })).not.toBeInTheDocument()
  })

  it('names a regulation it does not know yet in plain words, never by its id (organization#40)', async () => {
    const result = SCOPE_ANSWERED.result!
    const scope = { ...SCOPE_ANSWERED, result: { ...result, frameworks: [...result.frameworks, { framework: 'dora-2025', applies: 'no' as const, findings: [] }] } }
    renderPage(returning(scope))

    expect(await screen.findByRole('heading', { name: 'Outro regime' })).toBeInTheDocument()
    expect(screen.queryByText('dora-2025')).not.toBeInTheDocument()
  })

  it('shows the indicative classification with the MyCiber reminder', async () => {
    renderPage(returning(SCOPE_ANSWERED))

    const nis2 = await screen.findByRole('region', { name: 'Entidade importante' })
    expect(within(nis2).getByText('Enquadramento sugerido')).toBeInTheDocument()
    expect(within(nis2).getByText('Indicativo')).toBeInTheDocument()
    expect(within(nis2).getByText(/é um setor abrangido e a organização é pelo menos média empresa/)).toBeInTheDocument()
    expect(screen.getByText(MYCIBER_REMINDER)).toBeInTheDocument()
  })

  it('does not tell a company that is not covered to register on MyCiber', async () => {
    renderPage(returning(SCOPE_NOT_COVERED))

    await screen.findByRole('region', { name: 'Não abrangida' })
    expect(screen.queryByText(MYCIBER_REMINDER)).not.toBeInTheDocument()
    expect(screen.getByText(
      'Isto é uma sugestão. Pelas respostas dadas, a empresa não tem de se registar no CNCS. ' +
      'Se receber um Ato de Qualificação do CNCS, registe-o aqui.',
    )).toBeInTheDocument()
  })

  it('offers the essential practices to a company that is not covered, and only to it', async () => {
    renderPage(returning(SCOPE_NOT_COVERED))

    const offer = await screen.findByRole('link', { name: 'Ver as boas práticas essenciais' })
    expect(offer).toHaveAttribute('href', expect.stringMatching(/\/assessment$/))
    expect(screen.getByText(/A empresa não é obrigada a cumprir o regime NIS2, mas recomendamos/)).toBeInTheDocument()
  })

  it('does not offer them to a company the law covers, or to someone who cannot start an assessment', async () => {
    const covered = renderPage(returning(SCOPE_ANSWERED))
    await screen.findByRole('region', { name: 'Entidade importante' })
    expect(screen.queryByRole('link', { name: 'Ver as boas práticas essenciais' })).not.toBeInTheDocument()
    covered.unmount()

    renderPage(returning(SCOPE_NOT_COVERED), false)
    await screen.findByRole('region', { name: 'Não abrangida' })
    expect(screen.queryByRole('link', { name: 'Ver as boas práticas essenciais' })).not.toBeInTheDocument()
  })

  it('shows "O que implica" on the laws that apply and none on the one that does not', async () => {
    renderPage(returning(SCOPE_NOT_COVERED))

    const nis2 = (await screen.findByRole('heading', { name: 'NIS2' })).closest<HTMLElement>('[aria-labelledby]')!
    expect(within(nis2).queryByText('O que implica')).not.toBeInTheDocument()
    const gdpr = screen.getByRole('heading', { name: 'RGPD' }).closest<HTMLElement>('[aria-labelledby]')!
    expect(within(gdpr).getByText('O que implica')).toBeInTheDocument()
    expect(within(gdpr).getByText('Comunicar fugas de dados à CNPD em 72 horas, quando há risco para as pessoas.')).toBeInTheDocument()
  })

  it('keeps the dark NIS2 card for a covered company and a light one for "Não abrangida"', async () => {
    const covered = renderPage(returning(SCOPE_ANSWERED))
    expect(await screen.findByRole('region', { name: 'Entidade importante' })).toHaveClass('bg-brand-deep')
    covered.unmount()

    renderPage(returning(SCOPE_NOT_COVERED))
    expect(await screen.findByRole('region', { name: 'Não abrangida' })).not.toHaveClass('bg-brand-deep')
  })

  it('shows what the classification implies', async () => {
    renderPage(returning(SCOPE_ANSWERED))

    expect(await screen.findByText(NIS2_MEANING.important[0])).toBeInTheDocument()
  })

  it('lists NIS2, RGPD and the AI Act with their explanations', async () => {
    renderPage(returning(SCOPE_ANSWERED))

    const laws = await screen.findByRole('list', { name: 'Leis avaliadas' })
    expect(within(laws).getByRole('heading', { name: 'NIS2' })).toBeInTheDocument()
    expect(within(laws).getByRole('heading', { name: 'RGPD' })).toBeInTheDocument()
    expect(within(laws).getByRole('heading', { name: 'Regulamento da IA' })).toBeInTheDocument()
    expect(within(laws).getAllByText('Aplica-se')).toHaveLength(3)
    expect(within(laws).getByText('Trata dados de pessoas (clientes, trabalhadores ou contactos), por isso o RGPD aplica-se.')).toBeInTheDocument()
    expect(within(laws).getByText('RGPD, art. 2.º, n.º 1, art. 3.º, n.º 1, e art. 4.º, 1) e 2)')).toBeInTheDocument()
  })

  it('marks findings a consultant must confirm', async () => {
    renderPage(returning(SCOPE_ANSWERED))

    const finding = (await screen.findByText(/Pode ser um sistema de risco elevado/)).closest('li')!
    expect(within(finding).getByText('O consultor confirma')).toBeInTheDocument()
  })

  it('the official qualification replaces the suggestion', async () => {
    renderPage(returning(SCOPE_OFFICIAL))

    const nis2 = await screen.findByRole('region', { name: 'Entidade essencial' })
    expect(within(nis2).getByText('Qualificação oficial')).toBeInTheDocument()
    expect(within(nis2).getByText('Oficial · CNCS')).toBeInTheDocument()
    expect(within(nis2).getByText('Atribuída pelo CNCS no Ato de Qualificação de 15/01/2026. Referência: CNCS/QA/2026/0042.')).toBeInTheDocument()
    expect(screen.getByText('A sugestão do aLinha era Entidade importante. A partir de agora conta a qualificação do CNCS.')).toBeInTheDocument()
    expect(screen.queryByText(MYCIBER_REMINDER)).not.toBeInTheDocument()
    expect(screen.getByText(NIS2_MEANING.essential[0])).toBeInTheDocument()
  })

  it('says so when the CNCS confirms the suggestion', async () => {
    renderPage(returning({ ...SCOPE_OFFICIAL, nis2: { classification: 'important', official: true, suggested: 'important' } }))

    expect(await screen.findByText('A qualificação do CNCS confirma a sugestão do aLinha.')).toBeInTheDocument()
  })

  it('with only the official qualification, asks for the answers to show the laws', async () => {
    renderPage(returning({ ...SCOPE_OFFICIAL, answers: null, result: null, nis2: { classification: 'essential', official: true, suggested: null } }))

    expect(await screen.findByText('Responda às perguntas sobre a empresa para ver que leis se aplicam.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Responder às perguntas' }))
    expect(screen.getByRole('heading', { name: 'Passo 1 de 4Atividades' })).toBeInTheDocument()
  })

  it('"Mudar respostas" opens the questions with the saved answers', async () => {
    renderPage(returning(SCOPE_ANSWERED))

    fireEvent.click(await screen.findByRole('button', { name: 'Mudar respostas' }))

    expect(screen.getByLabelText('Fabrico de veículos automóveis, reboques e semirreboques')).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('region', { name: 'Entidade importante' })).toBeInTheDocument()
  })

  it('opens the form to register the official qualification', async () => {
    renderPage(returning(SCOPE_ANSWERED))

    fireEvent.click(await screen.findByRole('button', { name: 'Registar qualificação oficial' }))

    expect(screen.getByRole('dialog', { name: 'Registar qualificação oficial' })).toBeInTheDocument()
  })

  it('offers a correction once the qualification is registered', async () => {
    renderPage(returning(SCOPE_OFFICIAL))

    fireEvent.click(await screen.findByRole('button', { name: 'Corrigir' }))

    expect(screen.getByRole('dialog', { name: 'Corrigir qualificação oficial' })).toBeInTheDocument()
  })

  it('after a conflict, loads the qualification someone else registered into the form', async () => {
    // Someone else registered the Act after this page loaded: the server now has SCOPE_OFFICIAL.
    let onServer: Scope = SCOPE_ANSWERED
    const api = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        throw new ApiError(409, path, undefined, {
          code: 'VERSION_CONFLICT',
          detail: 'Os dados foram alterados entretanto. Recarregue a página e volte a fazer as alterações.',
        })
      }
      return onServer
    }) as unknown as PluginHost['api']
    renderPage(api)
    fireEvent.click(await screen.findByRole('button', { name: 'Registar qualificação oficial' }))
    onServer = SCOPE_OFFICIAL

    const form = screen.getByRole('dialog', { name: 'Registar qualificação oficial' })
    fireEvent.click(within(within(form).getByRole('group', { name: /Classificação atribuída pelo CNCS/ })).getByLabelText('Entidade importante'))
    fireEvent.change(within(form).getByLabelText('Data do Ato de Qualificação'), { target: { value: '2026-01-10' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Registar qualificação' }))
    expect(await within(form).findByText('Os dados foram alterados entretanto. Recarregue a página e volte a fazer as alterações.')).toBeInTheDocument()

    fireEvent.click(within(form).getByRole('button', { name: 'Carregar a qualificação atual' }))

    const correction = await screen.findByRole('dialog', { name: 'Corrigir qualificação oficial' })
    expect(within(correction).getByLabelText('Data do Ato de Qualificação')).toHaveValue('2026-01-15')
    expect(within(correction).getByLabelText(/Referência do Ato/)).toHaveValue('CNCS/QA/2026/0042')
    expect(within(correction).queryByText(/Os dados foram alterados entretanto/)).not.toBeInTheDocument()
  })

  it('hides the qualification and answer buttons from readers', async () => {
    renderPage(returning(SCOPE_ANSWERED), false)

    await screen.findByRole('region', { name: 'Entidade importante' })
    expect(screen.queryByRole('button', { name: 'Mudar respostas' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registar qualificação oficial' })).not.toBeInTheDocument()
  })
})
