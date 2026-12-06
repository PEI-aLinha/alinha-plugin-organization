import { useId } from 'react'
import { Field, RadioGroup, TextInput, type RadioOption } from '@alinha/ui'
import { CheckCard, CheckCardGroup } from './CheckCard'
import { SITUATIONS, type ScopeErrors, type ScopeForm, type Situation, type YesNo } from './scopeForm'

type Set = <K extends keyof ScopeForm>(key: K, value: ScopeForm[K]) => void

export interface StepProps {
  form: ScopeForm
  errors: ScopeErrors
  set: Set
}

const SITUATION_TEXT: Record<Situation, { label: string; hint: string }> = {
  publicBody: {
    label: 'É uma entidade pública',
    hint: 'Por exemplo, uma câmara municipal, um instituto público ou uma empresa do Estado.',
  },
  higherEducation: { label: 'É uma instituição de ensino superior', hint: 'Uma universidade ou um politécnico.' },
  criticalEntity: {
    label: 'O Estado identificou-a como entidade crítica',
    hint: 'Só se recebeu essa comunicação por escrito. Se não recebeu, não marque.',
  },
  significantImpact: {
    label: 'Se o serviço parasse, afetaria seriamente a segurança, a saúde ou muitas outras empresas',
    hint: 'Por exemplo, ser o único fornecedor de um serviço essencial na região.',
  },
}

/** Step 2: the rare facts the sector does not decide, in one list where "none of these" is the usual answer. */
export function SituationsStep({ form, errors, set }: StepProps) {
  const errorId = useId()
  const tick = (key: Situation, on: boolean) => {
    set(key, on)
    if (on) set('noSituation', false)
  }
  const tickNone = (on: boolean) => {
    set('noSituation', on)
    if (on) SITUATIONS.forEach((k) => set(k, false))
  }
  return (
    <div className="flex flex-col gap-6">
      <CheckCardGroup legend="Alguma destas situações se aplica à empresa? Na maioria das empresas, nenhuma se aplica."
        error={errors.situations} errorId={errorId}>
        {SITUATIONS.map((key) => (
          <CheckCard key={key} {...SITUATION_TEXT[key]} checked={form[key]} onChange={(on) => tick(key, on)} />
        ))}
        <CheckCard label="Nenhuma destas situações" checked={form.noSituation} onChange={tickNone} />
      </CheckCardGroup>
      <Field label="Balanço total do último ano, em euros" optional error={errors.balanceSheet} className="max-w-[360px]"
        hint="Está no relatório e contas. Uma empresa que fatura muito mas tem um balanço baixo pode ficar numa dimensão mais pequena.">
        {(p) => (
          <TextInput id={p.id} aria-describedby={p.describedBy} invalid={p.invalid} inputMode="numeric"
            placeholder="Ex.: 18 500 000" value={form.balanceSheet} onChange={(e) => set('balanceSheet', e.target.value)} />
        )}
      </Field>
    </div>
  )
}

const PERSONAL_DATA: RadioOption<YesNo>[] = [
  { value: 'yes', label: 'Sim', hint: 'Por exemplo, contactos de clientes, dados dos trabalhadores ou currículos.' },
  { value: 'no', label: 'Não', hint: 'Só guarda dados de outras empresas, como o nome, o NIF ou a morada.' },
]

const PERSONAL_DATA_DETAILS = [
  ['regularOrRiskyProcessing', 'Usa estes dados com regularidade',
    'Para faturar, pagar salários ou responder a clientes, por exemplo. Não conta se for só de vez em quando.'],
  ['specialOrCriminalData', 'Guarda dados de saúde, biométricos ou de registo criminal',
    'Por exemplo, baixas médicas, impressões digitais para registar o ponto ou certificados de registo criminal.'],
  ['largeScaleMonitoring', 'A atividade principal é acompanhar muitas pessoas',
    'Por exemplo, videovigilância ou publicidade online feita à medida de cada pessoa.'],
  ['largeScaleSpecialData', 'A atividade principal envolve dados sensíveis de muitas pessoas',
    'Por exemplo, uma clínica, um laboratório de análises ou uma seguradora de saúde.'],
] as const

/** Step 3: personal data (GDPR). The details only show after "yes". */
export function PersonalDataStep({ form, errors, set }: StepProps) {
  return (
    <div className="flex flex-col gap-6">
      <RadioGroup name="processesPersonalData" legend="A empresa guarda ou usa dados de pessoas (clientes, trabalhadores, contactos)?"
        columns={2} options={PERSONAL_DATA} value={form.processesPersonalData} error={errors.processesPersonalData}
        onChange={(v) => set('processesPersonalData', v)} />
      {form.processesPersonalData === 'yes' && (
        <fieldset className="flex min-w-0 flex-col gap-1.5">
          <legend className="mb-1.5 text-[0.8125rem] font-semibold text-ink-soft">Marque o que se aplica. Se nada se aplicar, continue.</legend>
          <div className="grid gap-2.5">
            {PERSONAL_DATA_DETAILS.map(([key, label, hint]) => (
              <CheckCard key={key} label={label} hint={hint} checked={form[key]} onChange={(on) => set(key, on)} />
            ))}
          </div>
        </fieldset>
      )}
    </div>
  )
}

const USES_AI: RadioOption<YesNo>[] = [
  { value: 'yes', label: 'Sim', hint: 'Por exemplo, ChatGPT ou Copilot, um chatbot no site ou um programa que escolhe candidatos.' },
  { value: 'no', label: 'Não' },
]

/** AI Act art. 3.º, 3): a provider offers the system under its own name "whether for payment or free of charge". */
const PROVIDES_AI: RadioOption<YesNo>[] = [
  { value: 'yes', label: 'Sim', hint: 'Pagos ou gratuitos, para clientes ou para o público.' },
  { value: 'no', label: 'Não' },
]

const AI_DETAILS = [
  ['highRiskArea', 'Para decidir sobre pessoas',
    'Recrutamento, avaliação de trabalhadores, crédito, seguros, educação ou identificação de pessoas.'],
  ['interactsOrGeneratesContent', 'Para falar com pessoas ou criar conteúdos',
    'Um chatbot que responde a clientes, ou imagens, vídeos ou textos feitos com IA que são publicados.'],
] as const

/** Step 4: artificial intelligence (AI Act). The details show when the company uses or provides AI. */
export function AiStep({ form, errors, set }: StepProps) {
  const usesOrProvides = form.usesAiSystems === 'yes' || form.providesAiSystems === 'yes'
  return (
    <div className="flex flex-col gap-6">
      <RadioGroup name="usesAiSystems" legend="A empresa usa ferramentas de inteligência artificial no trabalho?"
        columns={2} options={USES_AI} value={form.usesAiSystems} error={errors.usesAiSystems}
        onChange={(v) => set('usesAiSystems', v)} />
      <RadioGroup name="providesAiSystems" legend="Desenvolve sistemas de IA e disponibiliza-os com o seu nome?"
        columns={2} options={PROVIDES_AI} value={form.providesAiSystems} error={errors.providesAiSystems}
        onChange={(v) => set('providesAiSystems', v)} />
      {usesOrProvides && (
        <fieldset className="flex min-w-0 flex-col gap-1.5">
          <legend className="mb-1.5 text-[0.8125rem] font-semibold text-ink-soft">Para quê? Marque o que se aplica. Se nada se aplicar, continue.</legend>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {AI_DETAILS.map(([key, label, hint]) => (
              <CheckCard key={key} label={label} hint={hint} checked={form[key]} onChange={(on) => set(key, on)} />
            ))}
          </div>
        </fieldset>
      )}
    </div>
  )
}
