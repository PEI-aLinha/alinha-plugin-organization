import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, type PluginHost } from '@alinha/plugin-sdk'
import { renderWithHost } from '../test/renderWithHost'
import { AcceptInvitationPage, CANNOT_ACCEPT, invitationText } from './AcceptInvitationPage'

// The real countdown, unless a test forces a wait that is still running.
const forcedWait = vi.hoisted(() => ({ seconds: null as number | null }))
vi.mock('../shared/retryWait', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shared/retryWait')>()
  return {
    ...actual,
    useRetryWait: (error: unknown) => {
      const left = actual.useRetryWait(error)
      return forcedWait.seconds ?? left
    },
  }
})

describe('AcceptInvitationPage', () => {
  afterEach(() => {
    forcedWait.seconds = null
  })

  it('names who invited and the organization, sending the token in the body (organization#38)', async () => {
    const api = vi.fn(async () => ({ organizationName: 'Componentes Águeda, Lda.', invitedByName: 'Rui Santos', expiresAt: '2026-12-12T10:00:00Z' })) as unknown as PluginHost['api']
    renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation#segredo-123', host: { api } })

    expect(await screen.findByText(/Rui Santos convidou-o para trabalhar como analista na Componentes Águeda, Lda\., no aLinha\./)).toBeInTheDocument()
    expect(api).toHaveBeenCalledWith('/organization/invitations/preview', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ token: 'segredo-123' }),
    }))
  })

  it('shows the organization of the link it is on, not of an invitation opened before', async () => {
    const organizations: Record<string, string> = { primeiro: 'ACME, S.A.', segundo: 'Componentes Águeda, Lda.' }
    const api = vi.fn(async (_path: string, init?: RequestInit) => {
      const { token } = JSON.parse(String(init?.body)) as { token: string }
      return { organizationName: organizations[token], invitedByName: null, expiresAt: '2026-12-12T10:00:00Z' }
    }) as unknown as PluginHost['api']
    const { router } = renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation#primeiro', host: { api } })
    expect(await screen.findByText(/na ACME, S\.A\., no aLinha\./)).toBeInTheDocument()

    await router.navigate('/onboarding/invitation#segundo')

    expect(await screen.findByText(/na Componentes Águeda, Lda\., no aLinha\./)).toBeInTheDocument()
    expect(screen.queryByText(/ACME/)).not.toBeInTheDocument()
  })

  it('falls back to a generic sentence with what is not known', () => {
    expect(invitationText(undefined)).toBe('Foi convidado para trabalhar como analista numa organização, no aLinha.')
    expect(invitationText({ organizationName: 'ACME', invitedByName: null, expiresAt: '' }))
      .toBe('Foi convidado para trabalhar como analista na ACME, no aLinha.')
  })

  it('renders only its content: the onboarding layout already has the logo, <main> and #conteudo (#38)', () => {
    const { container } = renderWithHost(<AcceptInvitationPage />, { url: '/#abc' })
    expect(container.querySelector('main')).toBeNull()
    expect(container.querySelector('#conteudo')).toBeNull()
    expect(screen.queryByRole('img', { name: /aLinha/i })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Juntar-se à equipa' })).toBeInTheDocument()
  })

  it('accepts with the token from the fragment, then refreshes the session', async () => {
    const api = vi.fn(async () => undefined) as unknown as PluginHost['api']
    const reauthenticate = vi.fn(async () => undefined)
    renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation#segredo-123', host: { api, reauthenticate } })

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar convite' }))

    await waitFor(() => expect(reauthenticate).toHaveBeenCalledTimes(1))
    expect(api).toHaveBeenCalledWith('/organization/invitations/accept', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ token: 'segredo-123' }),
    }))
  })

  it('explains a link without its secret and sends nothing', () => {
    const api = vi.fn() as unknown as PluginHost['api']
    renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation', host: { api } })

    expect(screen.getByText('Este link de convite não está completo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aceitar convite' })).not.toBeInTheDocument()
    expect(api).not.toHaveBeenCalled()
  })

  it('says how long to wait after too many attempts and keeps the button off until then', async () => {
    const api = vi.fn(async () => {
      throw new ApiError(429, '/organization/invitations/accept', undefined,
        { code: 'TOO_MANY_REGISTRATIONS', detail: 'Foram feitas demasiadas tentativas. Tente novamente mais tarde.' }, { retryAfter: 90 })
    }) as unknown as PluginHost['api']
    renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation#segredo-123', host: { api } })

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar convite' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Pode tentar de novo dentro de 2 minutos.')
    expect(screen.getByRole('button', { name: 'Aceitar convite' })).toBeDisabled()
  })

  it('shows the server message when the invitation is for another email', async () => {
    const detail = 'Este convite foi enviado para outro email. Entre com a conta desse email para o aceitar.'
    const api = vi.fn(async () => {
      throw new ApiError(403, '/organization/invitations/accept', undefined, { code: 'INVITATION_FOR_ANOTHER_EMAIL', detail })
    }) as unknown as PluginHost['api']
    const reauthenticate = vi.fn()
    renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation#segredo-123', host: { api, reauthenticate } })

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar convite' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
    expect(reauthenticate).not.toHaveBeenCalled()
  })

  it('tells an account that cannot accept yet (e.g. unverified email) what to do', async () => {
    const api = vi.fn(async () => {
      throw new ApiError(403, '/organization/invitations/accept')
    }) as unknown as PluginHost['api']
    renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation#segredo-123', host: { api } })

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar convite' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(CANNOT_ACCEPT)
  })

  it('lets the person retry the session refresh without accepting twice', async () => {
    const api = vi.fn(async () => undefined) as unknown as PluginHost['api']
    const reauthenticate = vi.fn().mockRejectedValueOnce(new ApiError(503, '/auth/refresh')).mockResolvedValueOnce(undefined)
    renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation#segredo-123', host: { api, reauthenticate } })

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar convite' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))

    await waitFor(() => expect(reauthenticate).toHaveBeenCalledTimes(2))
    const accepts = (api as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(([path]) => path === '/organization/invitations/accept')
    expect(accepts).toHaveLength(1)
  })

  it('keeps the session refresh retry on while a wait for accepting is still running', async () => {
    const api = vi.fn(async () => undefined) as unknown as PluginHost['api']
    const reauthenticate = vi.fn().mockRejectedValueOnce(new ApiError(503, '/auth/refresh')).mockResolvedValueOnce(undefined)
    renderWithHost(<AcceptInvitationPage />, { url: '/onboarding/invitation#segredo-123', host: { api, reauthenticate } })

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar convite' }))
    forcedWait.seconds = 90
    const retry = await screen.findByRole('button', { name: 'Tentar de novo' })

    expect(retry).toBeEnabled()
    fireEvent.click(retry)
    await waitFor(() => expect(reauthenticate).toHaveBeenCalledTimes(2))
  })
})
