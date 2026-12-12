import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { ApiError, type PluginHost } from '@alinha/plugin-sdk'
import { loadDraft, markRegistered, registration, saveDraft } from './draft'
import { EMPTY_ORGANIZATION } from './organizationForm'
import { sectorById } from './sectors'
import { RegistrationWizard } from './RegistrationWizard'
import { VALID } from '../test/fixtures'
import { renderWithHost } from '../test/renderWithHost'

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
/** Picks an option of a `@alinha/ui` Select (Radix): open it from the keyboard, then click the option. */
const choose = (label: string, option: string) => {
  fireEvent.keyDown(screen.getByLabelText(label), { key: 'Enter' })
  fireEvent.click(screen.getByRole('option', { name: option }))
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const stepTitle = () => screen.getByRole('heading', { level: 2 })

const SECTOR_LABEL = sectorById('industria')!.label
const SUBSECTOR_LABEL = sectorById('industria')!.subsectors.find((s) => s.id === 'automoveis')!.label

const REAUTH_FAILED = 'Não foi possível entrar na organização. Recarregue a página ou entre de novo.'
const PROFILE = { id: 'org-1', version: 0, name: 'Componentes Águeda, Lda.' }
const problem = (status: number, body: object) => new ApiError(status, '/organization/registration', undefined, body)

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

function fillCompany() {
  type('Denominação', VALID.name)
  type('NIF', VALID.nif)
  type('Código CAE principal', VALID.cae)
}

describe('RegistrationWizard', () => {
  it('starts on the company step and blocks "Continuar" with inline errors', async () => {
    renderWithHost(<RegistrationWizard />)
    expect(stepTitle()).toHaveTextContent('Passo 1 de 5Empresa')
    click('Continuar')
    expect(await screen.findByText('Indique o nome da empresa, como está na certidão permanente.')).toBeInTheDocument()
    expect(screen.getByLabelText('NIF')).toHaveAttribute('aria-invalid', 'true')
    await waitFor(() => expect(screen.getByLabelText('Denominação')).toHaveFocus())
    expect(stepTitle()).toHaveTextContent('Empresa')
  })

  it('sizes NIF and CAE to their digits, with an example in the field (organization#41)', () => {
    renderWithHost(<RegistrationWizard />)

    // 9 digits for the NIF plus two separators, which the server ignores ("509 180 027"); 5 for the CAE.
    expect(screen.getByLabelText('NIF')).toHaveAttribute('maxLength', '11')
    expect(screen.getByLabelText('NIF')).toHaveAttribute('placeholder', 'Ex.: 509 180 027')
    expect(screen.getByLabelText('Código CAE principal')).toHaveAttribute('maxLength', '5')
    expect(screen.getByLabelText('Código CAE principal')).toHaveAttribute('placeholder', 'Ex.: 29320')
  })

  it('says what kind of holder a valid NIF is, and nothing for an invalid one', () => {
    renderWithHost(<RegistrationWizard />)

    type('NIF', '509180028')
    expect(screen.queryByText('NIF de empresa (pessoa coletiva).')).not.toBeInTheDocument()
    type('NIF', '509 180 027')
    expect(screen.getByText('NIF de empresa (pessoa coletiva).')).toBeInTheDocument()
  })

  it('suggests the sector from the CAE and fills it only after the person accepts', async () => {
    renderWithHost(<RegistrationWizard />)
    fillCompany()
    click('Continuar')

    expect(await screen.findByText(/Pelo código CAE 29320, o setor pode ser/)).toBeInTheDocument()
    expect(screen.getByLabelText('Setor')).toHaveTextContent('Escolher o setor…')
    click('Usar esta sugestão')

    expect(screen.getByLabelText('Setor')).toHaveTextContent(SECTOR_LABEL)
    expect(screen.getByLabelText('Subsetor')).toHaveTextContent(SUBSECTOR_LABEL)
    expect(screen.queryByText(/Pelo código CAE/)).not.toBeInTheDocument()
  })

  it('explains NIF and CAE in an (i) instead of a hint under the field (organization#41)', () => {
    renderWithHost(<RegistrationWizard />)

    expect(screen.queryByText('9 dígitos.')).not.toBeInTheDocument()
    const tip = screen.getByRole('button', { name: 'Sobre o NIF' })
    expect(tip).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(tip)
    expect(tip).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('tooltip')).toHaveTextContent('São 9 dígitos')
    fireEvent.keyDown(tip, { key: 'Escape' })
    expect(tip).toHaveAttribute('aria-expanded', 'false')
    // The tip is not part of the field's name.
    expect(screen.getByLabelText('NIF')).toBeInTheDocument()
  })

  it('goes through every step to the summary, with the step in the URL', async () => {
    const { router } = renderWithHost(<RegistrationWizard />)
    fillCompany()
    click('Continuar')
    await waitFor(() => expect(stepTitle()).toHaveTextContent('Atividade'))
    expect(router.state.location.search).toBe('?step=activity')
    choose('Setor', SECTOR_LABEL)
    choose('Subsetor', SUBSECTOR_LABEL)
    type('Serviços prestados', VALID.services)
    click('Continuar')
    await waitFor(() => expect(stepTitle()).toHaveTextContent('Dimensão'))
    type('Número de trabalhadores', VALID.employees)
    type('Volume de negócios anual (€)', VALID.turnover)
    click('Continuar')
    await waitFor(() => expect(stepTitle()).toHaveTextContent('Contactos'))
    type('Morada', VALID.address)
    type('Código postal', VALID.postalCode)
    type('Localidade', VALID.city)
    type('Telefone', VALID.phone)
    type('Email geral', VALID.email)
    click('Sou eu (Rui Santos)')
    expect(screen.getByLabelText('Nome')).toHaveValue('Rui Santos')
    type('Telefone disponível a qualquer hora', VALID.contactPhone)
    click('Continuar')
    await waitFor(() => expect(stepTitle()).toHaveTextContent('Confirme os dados'))
    expect(screen.getByText('Indústria transformadora · Fabrico de veículos automóveis, reboques e componentes')).toBeInTheDocument()
    expect(stepTitle()).toHaveFocus()
  })

  it('goes back without losing what was typed', async () => {
    renderWithHost(<RegistrationWizard />)
    fillCompany()
    click('Continuar')
    await waitFor(() => expect(stepTitle()).toHaveTextContent('Atividade'))
    click('Voltar')
    await waitFor(() => expect(stepTitle()).toHaveTextContent('Empresa'))
    expect(screen.getByLabelText('Denominação')).toHaveValue(VALID.name)
  })

  it('does not let the URL skip an incomplete step', () => {
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary' })
    expect(stepTitle()).toHaveTextContent('Empresa')
  })

  it('resumes a saved draft where it stopped', () => {
    saveDraft('u1', { ...VALID, employees: '', turnover: '' })
    renderWithHost(<RegistrationWizard />)
    expect(screen.getByText(/Retomámos o registo/)).toBeInTheDocument()
    expect(stepTitle()).toHaveTextContent('Dimensão')
  })

  it('says there is nothing to save when no field is filled in, and keeps no draft', () => {
    renderWithHost(<RegistrationWizard />)
    type('Denominação', 'Acme')
    type('Denominação', '')
    click('Guardar e continuar mais tarde')
    expect(screen.getByRole('status')).toHaveTextContent('Nada para guardar: ainda não preencheu nenhum campo.')
    expect(screen.getByRole('status')).not.toHaveTextContent('Guardado')
    expect(loadDraft('u1')).toBeNull()
  })

  it('saves the draft on request and while typing', async () => {
    renderWithHost(<RegistrationWizard />)
    type('Denominação', 'Acme')
    click('Guardar e continuar mais tarde')
    expect(screen.getByRole('status')).toHaveTextContent('Guardado neste navegador: 1 de 16 campos preenchidos.')
    expect(loadDraft('u1')).toEqual({ ...EMPTY_ORGANIZATION, name: 'Acme' })
    type('NIF', '5')
    await waitFor(() => expect(loadDraft('u1')?.nif).toBe('5'))
  })

  it('registers the organization, clears the draft and offers to sign in again', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => PROFILE) as unknown as PluginHost['api']
    const { host } = renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    expect(await screen.findByRole('heading', { name: 'Registo concluído: Componentes Águeda, Lda.' })).toBeInTheDocument()
    const [path, init] = vi.mocked(api).mock.calls[0] as [string, RequestInit]
    expect(path).toBe('/organization/registration')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toMatchObject({ nif: '509180027', employees: 120, contacts: { email: 'geral@compagueda.pt' } })
    expect(loadDraft('u1')).toBeNull()
    expect(registration('u1')).toEqual({ name: 'Componentes Águeda, Lda.' })
    click('Entrar na organização')
    // Next step after registering: the scope questions of the new organization (#35).
    expect(host.reauthenticate).toHaveBeenCalledWith('/?to=organization/scope')
  })

  it('offers to sign in again, not an empty form, when the account registered on an earlier visit', () => {
    markRegistered('u1', 'Componentes Águeda, Lda.')
    const { host } = renderWithHost(<RegistrationWizard />)
    expect(screen.getByRole('heading', { name: 'Registo concluído: Componentes Águeda, Lda.' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Denominação')).not.toBeInTheDocument()
    click('Entrar na organização')
    // It may have answered the scope questions since: its home page, not the questions again.
    expect(host.reauthenticate).toHaveBeenCalledWith('/')
  })

  it('opens the home page when the earlier visit did not learn the organization\'s name (409)', () => {
    markRegistered('u1')
    const { host } = renderWithHost(<RegistrationWizard />)
    expect(screen.getByRole('heading', { name: 'A sua organização já está registada' })).toBeInTheDocument()
    click('Entrar na organização')
    expect(host.reauthenticate).toHaveBeenCalledWith('/')
  })

  it('stays on the step being typed when the URL asks for a later one (#43)', async () => {
    // `?step=size` with the company step incomplete: the wizard shows "Empresa". Finishing its last field must not
    // move on by itself; only "Continuar" does.
    renderWithHost(<RegistrationWizard />, { url: '/?step=size' })
    expect(stepTitle()).toHaveTextContent('Empresa')
    fillCompany()
    expect(stepTitle()).toHaveTextContent('Empresa')
    expect(screen.getByLabelText('Código CAE principal')).toHaveValue(VALID.cae)
    click('Continuar')
    await waitFor(() => expect(stepTitle()).toHaveTextContent('Atividade'))
  })

  it('says so when signing in again fails after a 409 (#43)', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => { throw problem(409, { code: 'ORGANIZATION_ALREADY_EXISTS' }) }) as unknown as PluginHost['api']
    const reauthenticate = vi.fn(async () => { throw new Error('refresh failed') })
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api, reauthenticate } })
    click('Registar organização')
    expect(await screen.findByText(REAUTH_FAILED)).toBeInTheDocument()
  })

  it('says so when "Entrar na organização" cannot sign in again (#43)', async () => {
    markRegistered('u1', 'Componentes Águeda, Lda.')
    const reauthenticate = vi.fn(async () => { throw new Error('refresh failed') })
    renderWithHost(<RegistrationWizard />, { host: { reauthenticate } })
    click('Entrar na organização')
    expect(await screen.findByText(REAUTH_FAILED)).toBeInTheDocument()
  })

  it('tells screen readers which steps are done', () => {
    saveDraft('u1', VALID)
    renderWithHost(<RegistrationWizard />, { url: '/?step=size' })
    const steps = screen.getByRole('navigation', { name: 'Passos do registo' })
    expect(steps.querySelectorAll('li')[0]).toHaveTextContent('concluído')
    expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent('Dimensão')
  })

  it('goes back to a done step from the stepper', async () => {
    saveDraft('u1', VALID)
    const { router } = renderWithHost(<RegistrationWizard />, { url: '/?step=size' })
    click(/Empresa/)
    await waitFor(() => expect(stepTitle()).toHaveTextContent('Empresa'))
    expect(router.state.location.search).toBe('?step=company')
  })

  it('shows the server field errors on their step', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => {
      throw problem(422, { code: 'VALIDATION_FAILED', detail: 'Há dados por corrigir.', errors: [{ field: 'address.postalCode', message: 'Código postal recusado.' }] })
    }) as unknown as PluginHost['api']
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    expect(await screen.findByText('Código postal recusado.')).toBeInTheDocument()
    expect(stepTitle()).toHaveTextContent('Contactos')
    await waitFor(() => expect(screen.getByLabelText('Código postal')).toHaveFocus())
    type('Código postal', '3750-751')
    expect(screen.queryByText('Código postal recusado.')).not.toBeInTheDocument()
  })

  it('sends a taken NIF back to the company step', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => {
      throw problem(409, { code: 'NIF_ALREADY_REGISTERED', detail: 'Já existe uma organização registada com este NIF.' })
    }) as unknown as PluginHost['api']
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    expect(await screen.findByText('Já existe uma organização registada com este NIF.')).toBeInTheDocument()
    expect(stepTitle()).toHaveTextContent('Empresa')
  })

  it('signs in again when the account already has an organization', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => { throw problem(409, { code: 'ORGANIZATION_ALREADY_EXISTS' }) }) as unknown as PluginHost['api']
    const { host } = renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    await waitFor(() => expect(host.reauthenticate).toHaveBeenCalledWith('/'))
    expect(loadDraft('u1')).toBeNull()
    expect(registration('u1')).toEqual({ name: null })
  })

  it('shows "already registered" when the account comes back after a 409, before signing in again', () => {
    markRegistered('u1')
    renderWithHost(<RegistrationWizard />)
    expect(screen.getByRole('heading', { name: 'A sua organização já está registada' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Denominação')).not.toBeInTheDocument()
  })

  it('lets the person back to the form when signing in again did not bring the organization', () => {
    markRegistered('u1')
    renderWithHost(<RegistrationWizard />)
    click('Já entrei de novo e continuo sem organização')
    expect(screen.getByLabelText('Denominação')).toBeInTheDocument()
    expect(registration('u1')).toBeNull()
  })

  it('a pending autosave does not bring the draft back after a 409', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => { throw problem(409, { code: 'ORGANIZATION_ALREADY_EXISTS' }) }) as unknown as PluginHost['api']
    // Opening the wizard schedules an autosave; the 409 arrives before it fires.
    const { host } = renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    await waitFor(() => expect(host.reauthenticate).toHaveBeenCalledWith('/'))
    await new Promise((resolve) => setTimeout(resolve, 500)) // past the autosave delay
    expect(loadDraft('u1')).toBeNull()
  })

  it('shows the server message when registering is not possible right now', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => {
      throw problem(429, { code: 'TOO_MANY_REGISTRATIONS', detail: 'Foram feitas demasiadas tentativas. Tente novamente mais tarde.' })
    }) as unknown as PluginHost['api']
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    expect(await screen.findByRole('alert')).toHaveTextContent('Foram feitas demasiadas tentativas. Tente novamente mais tarde.')
  })

  it('says how long to wait after too many attempts and keeps the button off until then', async () => {
    saveDraft('u1', VALID)
    let calls = 0
    const api = vi.fn(async () => {
      calls += 1
      throw new ApiError(429, '/organization/registration', undefined,
        { code: 'TOO_MANY_REGISTRATIONS', detail: 'Foram feitas demasiadas tentativas. Tente novamente mais tarde.' }, { retryAfter: 3434 })
    }) as unknown as PluginHost['api']
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')

    expect(await screen.findByRole('alert')).toHaveTextContent('Pode tentar de novo dentro de 58 minutos.')
    expect(screen.getByRole('button', { name: 'Registar organização' })).toBeDisabled()
    click('Registar organização')
    expect(calls).toBe(1)
  })

  it('lets the person try again once the wait has passed', async () => {
    // Only the countdown's clock is fake: the request and findByRole keep their real timers.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      saveDraft('u1', VALID)
      const api = vi.fn(async () => {
        throw new ApiError(429, '/organization/registration', undefined, { code: 'TOO_MANY_REGISTRATIONS' }, { retryAfter: 1 })
      }) as unknown as PluginHost['api']
      renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
      click('Registar organização')

      expect(await screen.findByRole('alert')).toHaveTextContent('Pode tentar de novo dentro de 1 segundo.')
      expect(screen.getByRole('button', { name: 'Registar organização' })).toBeDisabled()
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.getByRole('alert')).toHaveTextContent('Já pode tentar de novo.')
      expect(screen.getByRole('button', { name: 'Registar organização' })).toBeEnabled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the plain message, not the server text, for an unexpected server error', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => {
      throw problem(500, { detail: 'could not execute statement [ERROR: relation "x" does not exist]' })
    }) as unknown as PluginHost['api']
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Não foi possível concluir o registo.')
    expect(alert).not.toHaveTextContent('relation')
  })

  it('shows a plain message on a network failure', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => { throw new TypeError('Failed to fetch') }) as unknown as PluginHost['api']
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível concluir o registo.')
  })

  it('shows the server message when a validation error names no field it knows', async () => {
    saveDraft('u1', VALID)
    const api = vi.fn(async () => {
      throw problem(422, { code: 'VALIDATION_FAILED', detail: 'Há dados por corrigir.', errors: [{ field: 'unknownField', message: 'Recusado.' }] })
    }) as unknown as PluginHost['api']
    renderWithHost(<RegistrationWizard />, { url: '/?step=summary', host: { api } })
    click('Registar organização')
    expect(await screen.findByRole('alert')).toHaveTextContent('Há dados por corrigir.')
    expect(stepTitle()).toHaveTextContent('Confirme os dados')
  })

  it('reads and saves no draft until the account is known', () => {
    vi.useFakeTimers()
    try {
      const getItem = vi.spyOn(Storage.prototype, 'getItem')
      const setItem = vi.spyOn(Storage.prototype, 'setItem')
      renderWithHost(<RegistrationWizard />, { host: { user: null } })
      vi.advanceTimersByTime(1_000) // past the autosave delay
      expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
      // Only the draft keys: the router keeps its own state in sessionStorage.
      const draftKeys = (calls: unknown[][]) => calls.map(([key]) => String(key)).filter((key) => key.startsWith('alinha-registration'))
      expect(draftKeys(getItem.mock.calls)).toEqual([])
      expect(draftKeys(setItem.mock.calls)).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })
})
