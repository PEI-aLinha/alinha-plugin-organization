import { screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, type PluginHost } from '@alinha/plugin-sdk'
import { renderWithHost } from '../test/renderWithHost'
import { ConsultantCard, type Consultant } from './ConsultantCard'

const render = (answer: Consultant[] | Error) => {
  const api = vi.fn(async () => {
    if (answer instanceof Error) throw answer
    return answer
  }) as unknown as PluginHost['api']
  renderWithHost(<ConsultantCard />, { host: { api } })
  return api
}

describe('ConsultantCard (organization#36)', () => {
  it('shows the consultant with an e-mail link and the emergency phone to call', async () => {
    const api = render([{ name: 'Marta Costa', email: 'marta@consultora.pt', emergencyPhone: '912345678' }])

    expect(await screen.findByText('Marta Costa')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'marta@consultora.pt' })).toHaveAttribute('href', 'mailto:marta@consultora.pt')
    expect(screen.getByRole('link', { name: /912 345 678/ })).toHaveAttribute('href', 'tel:+351912345678')
    expect(screen.getByText(/também para emergências/)).toBeInTheDocument()
    expect(api).toHaveBeenCalledWith('/organization/consultants', expect.anything())
  })

  it.each(['912 345 678', '912.345.678', '912-345-678'])('groups and dials %s as a Portuguese number', async (phone) => {
    render([{ name: 'Marta Costa', email: null, emergencyPhone: phone }])

    expect(await screen.findByRole('link', { name: /912 345 678/ })).toHaveAttribute('href', 'tel:+351912345678')
  })

  it('shows every consultant, each with their own emergency phone', async () => {
    render([
      { name: 'Marta Costa', email: 'marta@consultora.pt', emergencyPhone: '912345678' },
      { name: 'João Lopes', email: 'joao@consultora.pt', emergencyPhone: '934 567 890' },
    ])

    expect(await screen.findByText('Os seus consultores')).toBeInTheDocument()
    const [marta, joao] = screen.getAllByRole('listitem')
    expect(within(marta).getByText('Marta Costa')).toBeInTheDocument()
    expect(within(marta).getByRole('link', { name: /912 345 678/ })).toHaveAttribute('href', 'tel:+351912345678')
    expect(within(joao).getByText('João Lopes')).toBeInTheDocument()
    expect(within(joao).getByRole('link', { name: /934 567 890/ })).toHaveAttribute('href', 'tel:+351934567890')
  })

  it('says a consultant is being assigned when there is none yet', async () => {
    render([])

    expect(await screen.findByText(/Estamos a atribuir-lhe um consultor/)).toBeInTheDocument()
  })

  it('keeps a generic label and leaves out what the consultant has not got', async () => {
    render([{ name: null, email: null, emergencyPhone: null }])

    expect(await screen.findByText('O seu consultor', { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('does not take the page down when the contacts cannot be read', async () => {
    render(new ApiError(503, '/organization/consultants'))

    expect(await screen.findByText(/Não foi possível mostrar o contacto agora/)).toBeInTheDocument()
  })
})
