import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, type PluginHost } from '@alinha/plugin-sdk'
import { renderWithHost } from '../test/renderWithHost'
import { SCOPE_ANSWERED, SCOPE_EMPTY } from '../test/scopeFixtures'
import { ScopeQuestions } from './ScopeQuestions'
import type { Scope } from './scopeForm'

const CAR = 'Fabrico de veículos automóveis, reboques e semirreboques'
const NO_ACTIVITY = 'Nenhuma destas atividades'
const NO_SITUATION = 'Nenhuma destas situações'
const PERSONAL_DATA = 'A empresa guarda ou usa dados de pessoas (clientes, trabalhadores, contactos)?'
const USES_AI = 'A empresa usa ferramentas de inteligência artificial no trabalho?'
const PROVIDES_AI = 'Desenvolve sistemas de IA e disponibiliza-os com o seu nome?'
const HEALTH_DATA = 'Guarda dados de saúde, biométricos ou de registo criminal'

const choose = (question: string, answer: 'Sim' | 'Não') =>
  fireEvent.click(within(screen.getByRole('group', { name: question })).getByRole('radio', { name: new RegExp(`^${answer}`) }))
const tick = (label: string) => fireEvent.click(screen.getByLabelText(label))
const proceed = () => fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Ver o resultado' }))
const stepTitle = () => screen.getByRole('heading', { level: 2 })

/** Answers steps 1 and 2 with "none" and moves to step 3. */
const passFirstTwoSteps = () => {
  tick(NO_ACTIVITY)
  proceed()
  tick(NO_SITUATION)
  proceed()
}

const bodyOf = (api: PluginHost['api']) =>
  JSON.parse((api as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body as string)

function renderQuestions(scope: Scope = SCOPE_EMPTY, api?: PluginHost['api']) {
  const onSaved = vi.fn()
  const view = renderWithHost(<ScopeQuestions scope={scope} onSaved={onSaved} />, { toasts: true, ...(api ? { host: { api } } : {}) })
  return { ...view, onSaved }
}

describe('ScopeQuestions', () => {
  it('asks one step at a time, starting with the activities likely in the sector, unticked', () => {
    renderQuestions()

    expect(stepTitle()).toHaveTextContent('Passo 1 de 4Atividades')
    const likely = screen.getByRole('group', { name: 'Mais prováveis no seu setor' })
    expect(within(likely).getByLabelText(CAR)).not.toBeChecked()
    // The sector names the activity, never the legal reference.
    expect(screen.getByLabelText(CAR)).toHaveAccessibleDescription('Indústria transformadora')
    expect(screen.queryByText('Anexo II, 5.e)')).not.toBeInTheDocument()
    expect(screen.queryByText(PERSONAL_DATA)).not.toBeInTheDocument()
  })

  it('finds other activities by searching, without accents, and keeps a ticked one in sight', () => {
    renderQuestions()

    fireEvent.change(screen.getByLabelText('Procurar outra atividade'), { target: { value: 'eletricidade producao' } })
    tick('Produção de eletricidade')
    fireEvent.change(screen.getByLabelText('Procurar outra atividade'), { target: { value: '' } })

    expect(within(screen.getByRole('group', { name: 'Mais prováveis no seu setor' })).getByLabelText('Produção de eletricidade')).toBeChecked()
  })

  it('says when a search finds nothing, and lists every activity by sector on request', () => {
    renderQuestions()

    fireEvent.change(screen.getByLabelText('Procurar outra atividade'), { target: { value: 'padaria' } })
    expect(screen.getByText('Nenhuma atividade com essas palavras.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Ver todas as atividades por setor' }))
    expect(screen.getByText('Espaço', { selector: 'summary' })).toBeInTheDocument()
    expect(screen.getByText('Energia', { selector: 'summary' })).toBeInTheDocument()
  })

  it('ticking "none" clears the ticked activities, and ticking one clears "none"', () => {
    renderQuestions()
    const car = screen.getByLabelText(CAR)
    const none = screen.getByLabelText(NO_ACTIVITY)

    fireEvent.click(car)
    fireEvent.click(none)
    expect(none).toBeChecked()
    expect(car).not.toBeChecked()
    fireEvent.click(car)
    expect(none).not.toBeChecked()
  })

  it('does not move on before the step is answered, and focuses its question', () => {
    renderQuestions()

    proceed()

    expect(stepTitle()).toHaveTextContent('Atividades')
    const group = screen.getByRole('group', { name: 'Mais prováveis no seu setor' })
    expect(group).toHaveAttribute('aria-invalid', 'true')
    expect(group).toHaveAccessibleDescription('Escolha pelo menos um tipo, ou indique que nenhum descreve a empresa.')
    expect(within(group).getAllByRole('checkbox')[0]).toHaveFocus()
  })

  it('asks the special situations in one list, where "none" and a situation exclude each other', () => {
    renderQuestions()
    tick(NO_ACTIVITY)
    proceed()

    expect(stepTitle()).toHaveTextContent('Situações especiais')
    expect(stepTitle()).toHaveFocus()
    proceed()
    expect(screen.getByText('Escolha as situações que se aplicam, ou indique que nenhuma se aplica.')).toBeInTheDocument()

    tick('É uma entidade pública')
    tick(NO_SITUATION)
    expect(screen.getByLabelText('É uma entidade pública')).not.toBeChecked()
    tick('É uma instituição de ensino superior')
    expect(screen.getByLabelText(NO_SITUATION)).not.toBeChecked()
  })

  it('shows personal-data details only after answering yes', () => {
    renderQuestions()
    passFirstTwoSteps()

    expect(screen.queryByLabelText(HEALTH_DATA)).not.toBeInTheDocument()
    choose(PERSONAL_DATA, 'Sim')
    expect(screen.getByLabelText(HEALTH_DATA)).toBeInTheDocument()
  })

  it('shows AI details only when the company uses or provides AI', () => {
    renderQuestions()
    passFirstTwoSteps()
    choose(PERSONAL_DATA, 'Não')
    proceed()
    const detail = 'Para decidir sobre pessoas'

    choose(USES_AI, 'Não')
    choose(PROVIDES_AI, 'Não')
    expect(screen.queryByLabelText(detail)).not.toBeInTheDocument()
    choose(PROVIDES_AI, 'Sim')
    expect(screen.getByLabelText(detail)).toBeInTheDocument()
  })

  it('goes back with "Voltar" and the stepper; steps ahead are only reached with "Continuar"', () => {
    renderQuestions()
    passFirstTwoSteps()

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(stepTitle()).toHaveTextContent('Situações especiais')
    fireEvent.click(screen.getByRole('button', { name: /Atividades/ }))
    expect(stepTitle()).toHaveTextContent('Atividades')
    expect(screen.queryByRole('button', { name: /Situações especiais/ })).not.toBeInTheDocument()
  })

  it('sends the answers at the end and calls onSaved', async () => {
    const api = vi.fn(async () => SCOPE_ANSWERED) as unknown as PluginHost['api']
    const { onSaved } = renderQuestions(SCOPE_EMPTY, api)

    tick(CAR)
    proceed()
    tick('O Estado identificou-a como entidade crítica')
    proceed()
    choose(PERSONAL_DATA, 'Sim')
    tick(HEALTH_DATA)
    choose(PERSONAL_DATA, 'Não') // the ticked detail must not be sent
    proceed()
    expect(api).not.toHaveBeenCalled()
    choose(USES_AI, 'Não')
    choose(PROVIDES_AI, 'Não')
    submit()

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api).toHaveBeenCalledWith('/organization/scope/answers', expect.objectContaining({ method: 'PUT' }))
    const body = bodyOf(api)
    expect(body.version).toBeNull()
    expect(body.publicBody).toBe(false)
    expect(body.nis2).toEqual({ entityTypes: ['MOTOR_VEHICLE_MANUFACTURING'], criticalEntity: true, significantImpact: false, higherEducation: false })
    expect(body.gdpr).toEqual({
      processesPersonalData: false, regularOrRiskyProcessing: false, specialOrCriminalData: false,
      largeScaleMonitoring: false, largeScaleSpecialData: false,
    })
  })

  it('starts from the saved answers, so every step can be confirmed as it is', async () => {
    const api = vi.fn(async () => SCOPE_ANSWERED) as unknown as PluginHost['api']
    renderQuestions(SCOPE_ANSWERED, api)

    expect(screen.getByLabelText(CAR)).toBeChecked()
    proceed()
    expect(screen.getByLabelText(NO_SITUATION)).toBeChecked()
    proceed()
    expect(within(screen.getByRole('group', { name: PERSONAL_DATA })).getByRole('radio', { name: /^Sim/ })).toBeChecked()
    proceed()
    submit()

    await waitFor(() => expect(api).toHaveBeenCalled())
    expect(bodyOf(api).version).toBe(1)
    expect(await screen.findByText('Respostas guardadas.')).toBeInTheDocument()
  })

  it('takes a server field error back to its step and drops it once the answer changes', async () => {
    const message = 'Há um tipo de entidade que não existe. Recarregue a página e escolha de novo.'
    const api = vi.fn(async () => {
      throw new ApiError(422, '/organization/scope/answers', undefined, {
        code: 'VALIDATION_FAILED',
        detail: 'Há dados por corrigir.',
        errors: [{ field: 'nis2.entityTypes', message }],
      })
    }) as PluginHost['api']
    renderQuestions(SCOPE_ANSWERED, api)
    proceed()
    proceed()
    proceed()
    submit()

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(stepTitle()).toHaveTextContent('Atividades')
    tick(CAR)
    expect(screen.queryByText(message)).not.toBeInTheDocument()
  })

  it('shows the conflict message on a 409', async () => {
    const api = vi.fn(async () => {
      throw new ApiError(409, '/organization/scope/answers', undefined, {
        code: 'VERSION_CONFLICT',
        detail: 'Os dados foram alterados entretanto. Recarregue a página e volte a fazer as alterações.',
      })
    }) as PluginHost['api']
    renderQuestions(SCOPE_ANSWERED, api)
    proceed()
    proceed()
    proceed()

    submit()

    expect(await screen.findByText('Os dados foram alterados entretanto. Recarregue a página e volte a fazer as alterações.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Carregar as respostas atuais' })).toBeInTheDocument()
    expect(screen.getByText('Ao carregar, as respostas desta página são substituídas pelas que estão guardadas.')).toBeInTheDocument()
  })
})
