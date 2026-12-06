import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, errorMessage, fieldErrors, useApiMutation } from '@alinha/plugin-sdk'
import { Button, Card, Note, Stepper, useToast } from '@alinha/ui'
import { ActivitiesStep } from './ActivitiesStep'
import { focusFirstInvalid } from './focus'
import { AiStep, PersonalDataStep, SituationsStep, type StepProps } from './ScopeSteps'
import {
  SCOPE_STEPS, SITUATIONS, fromAnswers, stepOfField, toAnswersBody, validateScope, validateStep,
  type AnswersBody, type Nis2EntityType, type Scope, type ScopeErrorKey, type ScopeErrors, type ScopeForm,
} from './scopeForm'

/** Server field (JSON path) → the question that shows its message. */
const SERVER_FIELDS: Record<string, ScopeErrorKey> = {
  publicBody: 'situations',
  'nis2.criticalEntity': 'situations',
  'nis2.significantImpact': 'situations',
  'nis2.higherEducation': 'situations',
  'nis2.entityTypes': 'entityTypes',
  'aiAct.usesAiSystems': 'usesAiSystems',
  'aiAct.providesAiSystems': 'providesAiSystems',
  annualBalanceSheetEur: 'balanceSheet',
  gdpr: 'processesPersonalData',
  'gdpr.processesPersonalData': 'processesPersonalData',
  aiAct: 'usesAiSystems',
}

/**
 * The question whose message a change to this answer may fix: a follow-up box belongs to its parent question, so
 * ticking it clears the parent's server message too.
 */
const ERROR_ANCHOR: Partial<Record<keyof ScopeForm, ScopeErrorKey>> = {
  noEntityType: 'entityTypes',
  ...Object.fromEntries([...SITUATIONS, 'noSituation'].map((k) => [k, 'situations'])),
  regularOrRiskyProcessing: 'processesPersonalData',
  specialOrCriminalData: 'processesPersonalData',
  largeScaleMonitoring: 'processesPersonalData',
  largeScaleSpecialData: 'processesPersonalData',
  providesAiSystems: 'usesAiSystems',
  highRiskArea: 'usesAiSystems',
  interactsOrGeneratesContent: 'usesAiSystems',
}

const STEP_BODY = { situations: SituationsStep, personalData: PersonalDataStep, ai: AiStep } as const

const isLast = (index: number) => index === SCOPE_STEPS.length - 1

/**
 * The applicability questions (FR02, FR03, US34, organization#4), one short step at a time as in the prototype: what
 * the company does (NIS2 entity types), a few rare situations, personal data and AI. Each step is checked before the
 * next; the answers are only sent at the end. The stepper goes back to done steps; steps ahead need "Continuar".
 */
export function ScopeQuestions({ scope, onSaved, onCancel }: { scope: Scope; onSaved: () => void; onCancel?: () => void }) {
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [form, setForm] = useState<ScopeForm>(() => fromAnswers(scope.answers))
  const [index, setIndex] = useState(0)
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set())
  const [serverErrors, setServerErrors] = useState<ScopeErrors>({})
  // Bumped after a failed step or submit: the effect then focuses the first invalid question.
  const [failures, setFailures] = useState(0)
  // Bumped on every step change: the effect then moves the focus to the step's title.
  const [moves, setMoves] = useState(0)
  useEffect(() => {
    if (failures > 0) focusFirstInvalid(formRef.current)
  }, [failures])
  useEffect(() => {
    if (moves > 0) headingRef.current?.focus()
  }, [moves])
  const toast = useToast()
  const goTo = (i: number) => {
    setIndex(i)
    setMoves((n) => n + 1)
  }
  const save = useApiMutation<AnswersBody, Scope>({
    method: 'PUT',
    path: '/organization/scope/answers',
    invalidates: [['organization', 'scope']],
    onSuccess: () => {
      toast.show('Respostas guardadas.', 'success')
      onSaved()
    },
    onError: (error) => {
      const byField: ScopeErrors = {}
      for (const [field, message] of Object.entries(fieldErrors(error))) {
        const key = SERVER_FIELDS[field]
        if (key) byField[key] = message
      }
      setServerErrors(byField)
      const [first] = Object.keys(byField) as ScopeErrorKey[]
      if (!first) return
      // The message shows in the step that asks the question: go there, then focus it.
      setIndex(SCOPE_STEPS.findIndex((s) => s.id === stepOfField(first)))
      setFailures((n) => n + 1)
    },
  })

  const step = SCOPE_STEPS[index]
  const errors: ScopeErrors = { ...(checked.has(index) ? validateStep(step.id, form) : {}), ...serverErrors }
  /** A server message is about the answer as it was sent: once that answer changes, it no longer applies. */
  const clearServerError = (key: keyof ScopeForm) => {
    const anchor = ERROR_ANCHOR[key]
    const keys: ScopeErrorKey[] = anchor ? [key, anchor] : [key]
    setServerErrors((current) => {
      if (!keys.some((k) => k in current)) return current
      return Object.fromEntries(Object.entries(current).filter(([k]) => !keys.includes(k as ScopeErrorKey)))
    })
  }
  const set: StepProps['set'] = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }))
    clearServerError(key)
  }
  const toggleType = (id: Nis2EntityType, on: boolean) => {
    setForm((f) => ({
      ...f,
      noEntityType: on ? false : f.noEntityType,
      entityTypes: on ? [...f.entityTypes, id] : f.entityTypes.filter((t) => t !== id),
    }))
    clearServerError('entityTypes')
  }
  const setNoEntityType = (on: boolean) => {
    setForm((f) => ({ ...f, noEntityType: on, entityTypes: on ? [] : f.entityTypes }))
    clearServerError('entityTypes')
  }
  const conflict = save.error instanceof ApiError && save.error.status === 409
  const unmapped = save.isError && !conflict && Object.keys(serverErrors).length === 0

  const stepIsValid = (i: number) => Object.keys(validateStep(SCOPE_STEPS[i].id, form)).length === 0
  const hasServerError = Object.keys(serverErrors).some((k) => stepOfField(k as ScopeErrorKey) === step.id)

  const next = (e: FormEvent) => {
    e.preventDefault()
    setChecked((c) => new Set(c).add(index))
    if (!stepIsValid(index) || hasServerError) {
      setFailures((n) => n + 1)
      return
    }
    if (!isLast(index)) {
      goTo(index + 1)
      return
    }
    if (Object.keys(validateScope(form)).length > 0) return
    save.mutate(toAnswersBody(form, scope.answers?.version ?? null))
  }

  const StepBody = step.id === 'activities' ? null : STEP_BODY[step.id]

  return (
    <Card className="flex flex-col gap-7 px-7 py-7 max-md:px-5">
      <Stepper steps={SCOPE_STEPS.map(({ label }) => ({ label }))} current={index} label="Passos das perguntas"
        onStepClick={goTo} />
      <form ref={formRef} noValidate onSubmit={next} aria-labelledby="scope-step-title" className="flex max-w-[760px] flex-col gap-6">
        <h2 id="scope-step-title" ref={headingRef} tabIndex={-1} className="text-xl font-bold text-ink outline-none">
          <span className="block text-sm font-semibold text-ink-soft">Passo {index + 1} de {SCOPE_STEPS.length}</span>
          {step.label}
        </h2>

        {StepBody
          ? <StepBody form={form} errors={errors} set={set} />
          : <ActivitiesStep options={scope.entityTypes} form={form} errors={errors} onToggle={toggleType} onNone={setNoEntityType} />}

        {conflict && (
          <Note>
            <span className="flex flex-col items-start gap-2">
              <span>{errorMessage(save.error)}</span>
              <span>Ao carregar, as respostas desta página são substituídas pelas que estão guardadas.</span>
              <Button variant="secondary" size="sm"
                onClick={() => void queryClient.invalidateQueries({ queryKey: ['organization', 'scope'] })}>
                Carregar as respostas atuais
              </Button>
            </span>
          </Note>
        )}
        {unmapped && <p role="alert" className="text-[0.8125rem] font-semibold text-danger">{errorMessage(save.error)}</p>}

        <div className="flex flex-wrap items-center gap-3 max-sm:flex-col-reverse max-sm:items-stretch">
          {index > 0 && <Button variant="secondary" onClick={() => goTo(index - 1)} disabled={save.isPending}>Voltar</Button>}
          <Button type="submit" loading={save.isPending}>{isLast(index) ? 'Ver o resultado' : 'Continuar'}</Button>
          {onCancel && <Button variant="link" className="sm:ml-auto" onClick={onCancel}>Cancelar</Button>}
        </div>
      </form>
    </Card>
  )
}
