import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PluginHost } from '@alinha/plugin-sdk'
import { renderWithHost } from '../test/renderWithHost'
import { AccessReviewCard } from './AccessReviewCard'
import type { AccessReview } from './types'

const NEVER: AccessReview = { lastReviewedAt: null, nextDueOn: null, due: true, members: null }
const DONE: AccessReview = { lastReviewedAt: '2026-12-01T10:00:00Z', nextDueOn: '2027-03-01', due: false, members: 3 }

function setup(first: AccessReview, can: PluginHost['can'] = () => true) {
  let current = first
  const calls: Array<{ path: string; method?: string }> = []
  const api = vi.fn(async (path: string, init?: RequestInit) => {
    calls.push({ path, method: init?.method })
    if (init?.method === 'POST') { current = DONE; return DONE }
    return current
  }) as unknown as PluginHost['api']
  renderWithHost(<AccessReviewCard />, { host: { api, can }, toasts: true })
  return { calls }
}

describe('AccessReviewCard', () => {
  it('asks for the first review when there is none', async () => {
    setup(NEVER)

    expect(await screen.findByText('Ainda não confirmou quem tem acesso.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Confirmar acessos' })).toBeTruthy()
  })

  it('shows the last review, how many people it covered and when the next is due, with no button yet', async () => {
    setup(DONE)

    expect(await screen.findByText(/3 pessoas/)).toBeTruthy()
    expect(screen.getByText(/Próxima revisão/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Confirmar acessos' })).toBeNull()
  })

  it('offers the review again once it is due', async () => {
    setup({ ...DONE, nextDueOn: '2026-12-01', due: true })

    expect(await screen.findByText('A revisão está em atraso.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Confirmar acessos' })).toBeTruthy()
  })

  it('confirms with one POST and then shows the review as done', async () => {
    const { calls } = setup(NEVER)

    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar acessos' }))

    await waitFor(() => expect(screen.getByText(/3 pessoas/)).toBeTruthy())
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{ path: '/organization/access-review', method: 'POST' }])
    expect(screen.queryByRole('button', { name: 'Confirmar acessos' })).toBeNull()
  })

  it('does not offer to confirm to who cannot manage the team', async () => {
    setup(NEVER, (resource, action) => !(resource === 'member' && action === 'manage'))

    await screen.findByText('Ainda não confirmou quem tem acesso.')
    expect(screen.queryByRole('button', { name: 'Confirmar acessos' })).toBeNull()
  })
})
