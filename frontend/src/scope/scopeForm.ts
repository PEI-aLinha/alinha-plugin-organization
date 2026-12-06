import type { components } from '@alinha/api-client'
import { SECTION_TITLE } from './labels'

export type Scope = components['schemas']['OrganizationScope']
export type Answers = components['schemas']['ApplicabilityAnswers']
export type AnswersBody = components['schemas']['ApplicabilityAnswersUpdate']
export type EntityTypeOption = components['schemas']['EntityTypeOption']
export type Nis2EntityType = components['schemas']['Nis2EntityType']
export type Nis2Classification = components['schemas']['Nis2Classification']
export type Applies = components['schemas']['FrameworkApplicability']['applies']

export type YesNo = 'yes' | 'no'

/**
 * The applicability questions as the person answers them (organization#4). Nothing is assumed: yes/no questions
 * start unanswered (`null`), and the two lists (activities, special situations) need a tick or an explicit "none".
 * The follow-up checkboxes only count when their question is answered "yes".
 */
export interface ScopeForm {
  entityTypes: Nis2EntityType[]
  /** "None of these describes the company": ticked on purpose, so an empty list is never an oversight. */
  noEntityType: boolean
  /** Special situations, ticked in one list: each is rare, so "none of these" is the usual answer. */
  publicBody: boolean
  higherEducation: boolean
  criticalEntity: boolean
  significantImpact: boolean
  /** "None of these situations applies": ticked on purpose, like [noEntityType]. */
  noSituation: boolean
  /** Euros as typed (spaces and dots allowed); optional. */
  balanceSheet: string
  processesPersonalData: YesNo | null
  regularOrRiskyProcessing: boolean
  specialOrCriminalData: boolean
  largeScaleMonitoring: boolean
  largeScaleSpecialData: boolean
  usesAiSystems: YesNo | null
  providesAiSystems: YesNo | null
  highRiskArea: boolean
  interactsOrGeneratesContent: boolean
}

/** A question that can show a message: a form field, or `situations` for the list of special situations. */
export type ScopeErrorKey = keyof ScopeForm | 'situations'
export type ScopeErrors = Partial<Record<ScopeErrorKey, string>>

/** The special situations, in the order they are listed. */
export const SITUATIONS = ['publicBody', 'higherEducation', 'criticalEntity', 'significantImpact'] as const
export type Situation = (typeof SITUATIONS)[number]

export const EMPTY_SCOPE_FORM: ScopeForm = {
  entityTypes: [], noEntityType: false,
  publicBody: false, higherEducation: false, criticalEntity: false, significantImpact: false, noSituation: false,
  balanceSheet: '',
  processesPersonalData: null,
  regularOrRiskyProcessing: false, specialOrCriminalData: false, largeScaleMonitoring: false, largeScaleSpecialData: false,
  usesAiSystems: null, providesAiSystems: null,
  highRiskArea: false, interactsOrGeneratesContent: false,
}

const YES_NO_QUESTIONS = ['processesPersonalData', 'usesAiSystems', 'providesAiSystems'] as const satisfies readonly (keyof ScopeForm)[]

const ANSWER_REQUIRED = 'Escolha uma resposta.'
const PICK_A_TYPE = 'Escolha pelo menos um tipo, ou indique que nenhum descreve a empresa.'
const PICK_A_SITUATION = 'Escolha as situações que se aplicam, ou indique que nenhuma se aplica.'
const EUROS_ONLY = 'Use só números, em euros e sem cêntimos. Exemplo: 18 500 000.'

const yesNo = (value: boolean | undefined): YesNo => (value ? 'yes' : 'no')
/** Whole euros as typed by a person: spaces anywhere; dots only as thousands separators (`18.500.000`). */
const THOUSANDS_WITH_DOTS = /^\d{1,3}(\.\d{3})+$/
/** Beyond 15 digits a JavaScript number loses precision (and no balance sheet is that large). */
const MAX_EURO_DIGITS = 15
/**
 * The digits of an amount, or the text unchanged when it is not a whole amount (so validation refuses it):
 * `18.5` stays `18.5` instead of silently becoming 185.
 */
const euros = (typed: string) => {
  const compact = typed.replace(/\s/g, '')
  return THOUSANDS_WITH_DOTS.test(compact) ? compact.replace(/\./g, '') : compact
}
const isWholeEuros = (digits: string) => new RegExp(`^\\d{1,${MAX_EURO_DIGITS}}$`).test(digits)

/** The saved answers as a form; an empty one before the first save. */
export function fromAnswers(answers: Answers | null): ScopeForm {
  if (!answers) return EMPTY_SCOPE_FORM
  const { nis2, gdpr, aiAct } = answers
  const entityTypes = nis2.entityTypes ?? []
  const situations: Record<Situation, boolean> = {
    publicBody: answers.publicBody ?? false,
    higherEducation: nis2.higherEducation ?? false,
    criticalEntity: nis2.criticalEntity ?? false,
    significantImpact: nis2.significantImpact ?? false,
  }
  return {
    entityTypes,
    noEntityType: entityTypes.length === 0,
    ...situations,
    noSituation: !SITUATIONS.some((k) => situations[k]),
    balanceSheet: answers.annualBalanceSheetEur == null ? '' : String(answers.annualBalanceSheetEur),
    processesPersonalData: yesNo(gdpr.processesPersonalData),
    regularOrRiskyProcessing: gdpr.regularOrRiskyProcessing ?? false,
    specialOrCriminalData: gdpr.specialOrCriminalData ?? false,
    largeScaleMonitoring: gdpr.largeScaleMonitoring ?? false,
    largeScaleSpecialData: gdpr.largeScaleSpecialData ?? false,
    usesAiSystems: yesNo(aiAct.usesAiSystems),
    providesAiSystems: yesNo(aiAct.providesAiSystems),
    highRiskArea: aiAct.highRiskArea ?? false,
    interactsOrGeneratesContent: aiAct.interactsOrGeneratesContent ?? false,
  }
}

/** The messages to show; an empty object when the form can be sent. Same rules as the backend, plus "answer everything". */
export function validateScope(form: ScopeForm): ScopeErrors {
  const errors: ScopeErrors = {}
  if (form.entityTypes.length === 0 && !form.noEntityType) errors.entityTypes = PICK_A_TYPE
  if (!form.noSituation && !SITUATIONS.some((k) => form[k])) errors.situations = PICK_A_SITUATION
  for (const question of YES_NO_QUESTIONS) {
    if (form[question] === null) errors[question] = ANSWER_REQUIRED
  }
  if (form.balanceSheet.trim() && !isWholeEuros(euros(form.balanceSheet))) errors.balanceSheet = EUROS_ONLY
  return errors
}

/**
 * The body of `PUT /organization/scope/answers`. Follow-up answers of a question answered "no" are sent as false,
 * so a box ticked before changing the answer never makes the answers contradictory (the backend refuses those).
 */
export function toAnswersBody(form: ScopeForm, version: number | null): AnswersBody {
  const personalData = form.processesPersonalData === 'yes'
  const ai = form.usesAiSystems === 'yes' || form.providesAiSystems === 'yes'
  const balanceSheet = euros(form.balanceSheet)
  const situation = (key: Situation) => !form.noSituation && form[key]
  return {
    version,
    publicBody: situation('publicBody'),
    annualBalanceSheetEur: balanceSheet ? Number(balanceSheet) : null,
    nis2: {
      entityTypes: form.noEntityType ? [] : form.entityTypes,
      criticalEntity: situation('criticalEntity'),
      significantImpact: situation('significantImpact'),
      higherEducation: situation('higherEducation'),
    },
    gdpr: {
      processesPersonalData: personalData,
      regularOrRiskyProcessing: personalData && form.regularOrRiskyProcessing,
      specialOrCriminalData: personalData && form.specialOrCriminalData,
      largeScaleMonitoring: personalData && form.largeScaleMonitoring,
      largeScaleSpecialData: personalData && form.largeScaleSpecialData,
    },
    aiAct: {
      usesAiSystems: form.usesAiSystems === 'yes',
      providesAiSystems: form.providesAiSystems === 'yes',
      highRiskArea: ai && form.highRiskArea,
      interactsOrGeneratesContent: ai && form.interactsOrGeneratesContent,
    },
  }
}

/**
 * The section of an annex row: `Anexo I, 1.a)` → `Anexo I, 1.`. Compare sections with equality, never with
 * `startsWith`: `Anexo I, 1.` (energy) is a prefix of `Anexo I, 10.` (space).
 */
export function annexSection(reference: string): string {
  return reference.slice(0, reference.indexOf('.') + 1)
}

export interface EntityTypeSection {
  key: string
  title: string
  options: EntityTypeOption[]
}

/** Suggested types first; the others grouped by annex section, in the order they arrive (annex order). */
export function groupEntityTypes(options: EntityTypeOption[]): { suggested: EntityTypeOption[]; sections: EntityTypeSection[] } {
  const suggested = options.filter((o) => o.suggested)
  const sections = new Map<string, EntityTypeSection>()
  for (const o of options) {
    if (o.suggested) continue
    const key = annexSection(o.reference)
    const section = sections.get(key) ?? { key, title: SECTION_TITLE[key] ?? key, options: [] }
    section.options.push(o)
    sections.set(key, section)
  }
  return { suggested, sections: [...sections.values()] }
}

export type ScopeStepId = 'activities' | 'situations' | 'personalData' | 'ai'

/** The questions in steps, short enough to answer one at a time; each question belongs to exactly one step. */
export const SCOPE_STEPS: ReadonlyArray<{ id: ScopeStepId; label: string; fields: readonly ScopeErrorKey[] }> = [
  { id: 'activities', label: 'Atividades', fields: ['entityTypes', 'noEntityType'] },
  { id: 'situations', label: 'Situações especiais', fields: ['situations', ...SITUATIONS, 'noSituation', 'balanceSheet'] },
  { id: 'personalData', label: 'Dados de pessoas', fields: ['processesPersonalData', 'regularOrRiskyProcessing', 'specialOrCriminalData', 'largeScaleMonitoring', 'largeScaleSpecialData'] },
  { id: 'ai', label: 'Inteligência artificial', fields: ['usesAiSystems', 'providesAiSystems', 'highRiskArea', 'interactsOrGeneratesContent'] },
]

/** The step that asks this question. */
export function stepOfField(key: ScopeErrorKey): ScopeStepId {
  return SCOPE_STEPS.find((s) => s.fields.includes(key))?.id ?? 'activities'
}

/** The messages of one step only, to check it before moving on. */
export function validateStep(step: ScopeStepId, form: ScopeForm): ScopeErrors {
  return Object.fromEntries(Object.entries(validateScope(form)).filter(([key]) => stepOfField(key as ScopeErrorKey) === step))
}
