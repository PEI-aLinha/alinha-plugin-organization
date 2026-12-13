import { useId, type ReactNode } from 'react'
import { BadgeCheck, Check, CircleHelp, Info, Minus } from 'lucide-react'
import type { components } from '@alinha/api-client'
import { Link } from 'react-router'
import { formatDate, useHost } from '@alinha/plugin-sdk'
import { Badge, Button, Card, Eyebrow, Note, buttonClass, cn, usePaneMode } from '@alinha/ui'
import { PaneMore } from '../shared/PaneMore'
import { APPLIES_LABEL, FRAMEWORKS, IMPLICATIONS, MYCIBER_REMINDER, NIS2_LABEL, NIS2_MEANING, NOT_COVERED_REMINDER } from './labels'
import type { Applies, Scope } from './scopeForm'

type Finding = components['schemas']['ApplicabilityFinding']
type Framework = components['schemas']['FrameworkApplicability']

const NIS2 = 'nis2-qnrcs'

const APPLIES_ICON: Record<Applies, typeof Check> = { yes: Check, no: Minus, review: CircleHelp }

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {items.map((t) => (
        <li key={t} className="flex items-start gap-2.5 text-[0.9375rem] text-ink">
          <span aria-hidden className="mt-[7px] size-1.5 shrink-0 rounded-full bg-signal" />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  )
}

function Findings({ findings }: { findings: Finding[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {findings.map((f) => (
        <li key={f.id} className="flex flex-col gap-1">
          <span className="flex flex-wrap items-start gap-2 text-[0.9375rem] text-ink">
            <span>{f.explanation}</span>
            {f.review && <Badge tone="outline">O consultor confirma</Badge>}
          </span>
          <span className="text-[0.75rem] text-muted">{f.legalBasis}</span>
        </li>
      ))}
    </ul>
  )
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  const titleId = useId()
  return (
    <Card aria-labelledby={titleId} className="flex flex-col gap-4 px-6 py-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h2 id={titleId} className="section-title">{title}</h2>
        {action}
      </header>
      {children}
    </Card>
  )
}

/** A law beside the chat: name and verdict on one line, the reasons and what it implies folded behind «Detalhes». */
function PaneFrameworkRow({ framework }: { framework: Framework }) {
  const info = FRAMEWORKS[framework.framework] ?? { name: 'Outro regime', fullName: '', summary: '' }
  const implications = IMPLICATIONS[framework.framework]?.[framework.applies] ?? []
  const Icon = APPLIES_ICON[framework.applies]
  const applies = framework.applies === 'yes'
  return (
    <li className="flex flex-col gap-1 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className={cn('font-bold', framework.applies === 'no' && 'text-ink-soft')}>{info.name}</span>
        <Badge tone={applies ? 'dark' : framework.applies === 'review' ? 'outline' : 'neutral'}
          icon={<Icon className="size-3.5" strokeWidth={2.5} aria-hidden />}>
          {APPLIES_LABEL[framework.applies]}
        </Badge>
      </div>
      {info.fullName && <p className="truncate text-[0.75rem] text-muted">{info.fullName}</p>}
      {(framework.findings.length > 0 || implications.length > 0) && (
        <PaneMore summary="Detalhes" className="-ml-2">
          <div className="flex w-full flex-col gap-2 px-2 pt-1 text-[0.8125rem]">
            <Findings findings={framework.findings} />
            {implications.length > 0 && <Bullets items={implications} />}
          </div>
        </PaneMore>
      )}
    </li>
  )
}

function FrameworkCard({ framework }: { framework: Framework }) {
  // A regulation added to the rules before this page knows it: a neutral name, never the raw id (organization#40).
  const info = FRAMEWORKS[framework.framework] ?? { name: 'Outro regime', fullName: '', summary: '' }
  const titleId = useId()
  const applies = framework.applies === 'yes'
  const implications = IMPLICATIONS[framework.framework]?.[framework.applies] ?? []
  const Icon = APPLIES_ICON[framework.applies]
  return (
    <Card aria-labelledby={titleId} soft={framework.applies === 'no'}
      className={cn('flex h-full flex-col gap-3 px-6 py-6', applies && 'border-brand/30')}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={titleId} className={cn('text-[1.25rem] font-extrabold title-tight', framework.applies === 'no' && 'text-ink-soft')}>{info.name}</h3>
          {info.fullName && <p className="mt-1 text-[0.8125rem] text-ink-soft">{info.fullName}</p>}
        </div>
        <Badge tone={applies ? 'dark' : framework.applies === 'review' ? 'outline' : 'neutral'}
          icon={<Icon className="size-3.5" strokeWidth={2.5} aria-hidden />}>
          {APPLIES_LABEL[framework.applies]}
        </Badge>
      </header>
      {info.summary && <p className="text-[0.9375rem] text-ink-soft">{info.summary}</p>}
      <Findings findings={framework.findings} />
      {implications.length > 0 && (
        <section aria-labelledby={`${titleId}-implies`} className="flex flex-col gap-2 border-t border-line-soft pt-4">
          <Eyebrow id={`${titleId}-implies`}>O que implica</Eyebrow>
          <Bullets items={implications} />
        </section>
      )}
    </Card>
  )
}

/**
 * Result screen (FR02, FR03, US11, US34): the NIS2 classification that counts (the CNCS's once registered,
 * otherwise the indicative one) and what it implies, the laws that apply with plain explanations, and the official
 * CNCS qualification.
 */
export function ScopeResult({ scope, canEdit, onEditAnswers, onRegisterQualification }: {
  scope: Scope
  canEdit: boolean
  onEditAnswers: () => void
  onRegisterQualification: () => void
}) {
  const nis2TitleId = useId()
  const { can } = useHost()
  const inPane = usePaneMode()
  const { nis2, result, qualification } = scope
  if (!nis2) return null
  const official = nis2.official && qualification
  // A company the law covers gets the dark card; "not covered" and "to be confirmed" do not look like an obligation.
  const covered = nis2.classification === 'essential' || nis2.classification === 'important'
  const nis2Findings = result?.frameworks.find((f) => f.framework === NIS2)?.findings ?? []

  if (inPane) {
    return (
      <PaneScopeResult scope={scope} canEdit={canEdit} onEditAnswers={onEditAnswers} onRegisterQualification={onRegisterQualification}
        official={official ? official : null} covered={covered} showPromo={nis2.classification === 'not-covered' && !official && can('assessment', 'start')} />
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby={nis2TitleId} className={cn('flex flex-col gap-4 rounded-[20px] px-8 py-[30px] max-md:px-6',
          covered ? 'bg-brand-deep text-white' : 'border border-line-soft bg-paper-soft text-ink')}>
        <div className="flex flex-wrap items-center gap-3">
          <Eyebrow className={covered ? 'text-signal-soft' : undefined}>{official ? 'Qualificação oficial' : 'Enquadramento sugerido'}</Eyebrow>
          {official
            ? <Badge tone="signal" icon={<BadgeCheck className="size-3.5" aria-hidden />}>Oficial · CNCS</Badge>
            : <Badge tone="signal" icon={<Info className="size-3.5" aria-hidden />}>Indicativo</Badge>}
        </div>
        <h2 id={nis2TitleId} className="text-[2.125rem] font-extrabold title-tight max-md:text-[1.75rem]">{NIS2_LABEL[nis2.classification]}</h2>
        {official ? (
          <p className={cn('text-[0.9375rem] font-semibold', covered ? 'text-brand-soft' : 'text-ink-soft')}>
            Atribuída pelo CNCS no Ato de Qualificação de {formatDate(official.actDate)}.
            {official.actReference && ` Referência: ${official.actReference}.`}
          </p>
        ) : (
          <ul className={cn('flex flex-col gap-1.5 text-[0.9375rem] font-semibold', covered ? 'text-brand-soft' : 'text-ink-soft')}>
            {nis2Findings.map((f) => (
              <li key={f.id}>
                {f.explanation}
                {f.review && <> <Badge tone="signal">O consultor confirma</Badge></>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Note>
        {!official && (nis2.classification === 'not-covered' ? NOT_COVERED_REMINDER : MYCIBER_REMINDER)}
        {official && nis2.suggested && nis2.suggested !== nis2.classification
          && `A sugestão do aLinha era ${NIS2_LABEL[nis2.suggested]}. A partir de agora conta a qualificação do CNCS.`}
        {official && nis2.suggested === nis2.classification && 'A qualificação do CNCS confirma a sugestão do aLinha.'}
        {official && !nis2.suggested && 'Esta é a classificação atribuída pelo CNCS.'}
      </Note>

      {nis2.classification === 'not-covered' && !official && can('assessment', 'start') && (
        <Section title="Mesmo sem obrigação, proteja a empresa"
          action={<Link to="../../assessment" relative="path" className={buttonClass({ variant: 'primary' })}>Ver as boas práticas essenciais</Link>}>
          <p className="text-[0.9375rem] text-ink-soft">
            A empresa não é obrigada a cumprir o regime NIS2, mas recomendamos 21 boas práticas simples de cibersegurança,
            como cópias de segurança, atualizações e proteção do email. Responde às perguntas e fica com uma pontuação e um
            plano de ação.
          </p>
        </Section>
      )}

      <Section title="O que isto significa">
        <Bullets items={NIS2_MEANING[nis2.classification]} />
      </Section>

      <Section title="Que leis se aplicam à empresa"
        action={canEdit && result && <Button variant="secondary" onClick={onEditAnswers}>Mudar respostas</Button>}>
        {result ? (
          <ul aria-label="Leis avaliadas" className="grid gap-4 lg:grid-cols-3">
            {result.frameworks.map((f) => <li key={f.framework}><FrameworkCard framework={f} /></li>)}
          </ul>
        ) : (
          <div className="flex flex-col items-start gap-3">
            <p className="text-[0.9375rem] text-ink-soft">Responda às perguntas sobre a empresa para ver que leis se aplicam.</p>
            {canEdit && <Button onClick={onEditAnswers}>Responder às perguntas</Button>}
          </div>
        )}
      </Section>

      <Section title="Qualificação oficial do CNCS"
        action={canEdit && (
          <Button variant={qualification ? 'secondary' : 'primary'} onClick={onRegisterQualification}>
            {qualification ? 'Corrigir' : 'Registar qualificação oficial'}
          </Button>
        )}>
        {qualification ? (
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
            <div><dt className="text-[0.8125rem] text-muted">Classificação</dt><dd className="font-bold">{NIS2_LABEL[qualification.classification]}</dd></div>
            <div><dt className="text-[0.8125rem] text-muted">Data do Ato</dt><dd>{formatDate(qualification.actDate)}</dd></div>
            <div><dt className="text-[0.8125rem] text-muted">Referência</dt><dd>{qualification.actReference ?? '—'}</dd></div>
          </dl>
        ) : (
          <p className="text-[0.9375rem] text-ink-soft">
            Ainda não registou a qualificação oficial. Quando receber o Ato de Qualificação do CNCS, registe-o aqui: a
            classificação oficial passa a contar em vez da sugestão.
          </p>
        )}
      </Section>
    </div>
  )
}

/**
 * The scope beside the chat: the classification that counts in one block, the laws as one dense list (reasons behind
 * «Detalhes»), what it means behind «O que isto significa» and the official qualification in one line.
 */
function PaneScopeResult({ scope, canEdit, onEditAnswers, onRegisterQualification, official, covered, showPromo }: {
  scope: Scope
  canEdit: boolean
  onEditAnswers: () => void
  onRegisterQualification: () => void
  official: NonNullable<Scope['qualification']> | null
  covered: boolean
  showPromo: boolean
}) {
  const { nis2, result, qualification } = scope
  if (!nis2) return null
  return (
    <div className="flex flex-col gap-3">
      <section aria-label="Enquadramento NIS2"
        className={cn('flex flex-col gap-1 rounded-[14px] px-4 py-3', covered ? 'bg-brand-deep text-white' : 'border border-line-soft bg-paper-soft text-ink')}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[1.25rem] font-extrabold title-tight">{NIS2_LABEL[nis2.classification]}</h2>
          {official
            ? <Badge tone="signal" icon={<BadgeCheck className="size-3.5" aria-hidden />}>Oficial · CNCS</Badge>
            : <Badge tone="signal" icon={<Info className="size-3.5" aria-hidden />}>Indicativo</Badge>}
        </div>
        {official && (
          <p className={cn('text-[0.8125rem]', covered ? 'text-brand-soft' : 'text-ink-soft')}>
            Ato de {formatDate(official.actDate)}{official.actReference && ` · ${official.actReference}`}
          </p>
        )}
        <PaneMore summary="O que isto significa" className={cn('-ml-2', covered && '[&_summary]:text-signal-soft')}>
          <div className="w-full px-2 pt-1 text-[0.8125rem]"><Bullets items={NIS2_MEANING[nis2.classification]} /></div>
        </PaneMore>
      </section>

      {showPromo && (
        <Link to="../../assessment" relative="path" className={buttonClass({ variant: 'primary', size: 'sm' })}>Ver as boas práticas essenciais</Link>
      )}

      <section aria-label="Leis avaliadas" className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="section-title text-[0.9375rem]">Leis</h2>
          {canEdit && result && <Button variant="ghost" size="sm" onClick={onEditAnswers}>Mudar respostas</Button>}
        </div>
        {result ? (
          <ul className="divide-y divide-line-soft rounded-[14px] border border-line-soft bg-paper">
            {result.frameworks.map((f) => <PaneFrameworkRow key={f.framework} framework={f} />)}
          </ul>
        ) : canEdit && <Button size="sm" onClick={onEditAnswers}>Responder às perguntas</Button>}
      </section>

      <div className="flex items-center justify-between gap-2 rounded-[10px] border border-line-soft bg-paper px-3 py-2 text-[0.8125rem]">
        <span className="min-w-0">
          <span className="font-semibold">Qualificação do CNCS: </span>
          <span className="text-ink-soft">{qualification ? NIS2_LABEL[qualification.classification] : 'por registar'}</span>
        </span>
        {canEdit && (
          <Button variant={qualification ? 'ghost' : 'secondary'} size="sm" onClick={onRegisterQualification}>
            {qualification ? 'Corrigir' : 'Registar'}
          </Button>
        )}
      </div>
    </div>
  )
}
