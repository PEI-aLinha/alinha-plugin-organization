import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, Scale } from 'lucide-react'
import { ApiError, errorMessage, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { EmptyState, ErrorState, LegalAssistant, PageHeader, SkeletonRows, buttonClass, type AssistantAnswer } from '@alinha/ui'
import { QualificationModal } from './QualificationModal'
import { ScopeQuestions } from './ScopeQuestions'
import { ScopeResult } from './ScopeResult'
import type { Scope } from './scopeForm'

const TITLE = 'Âmbito regulatório'
const SUBTITLE = 'Que leis de cibersegurança, dados pessoais e inteligência artificial se aplicam à empresa.'

const isNotRegistered = (error: unknown) =>
  error instanceof ApiError && error.status === 404 && error.problem?.code === 'ORGANIZATION_NOT_REGISTERED'

/**
 * Regulatory scope of the organization (organization#4): the applicability questions, the indicative NIS2
 * classification and the laws that apply, and the official CNCS qualification, which overrides the suggestion.
 */
export function ScopePage() {
  const { api, can } = useHost()
  const canEdit = can('organization', 'edit')
  const scope = useApiQuery<Scope>(['organization', 'scope'], '/organization/scope')
  const [editing, setEditing] = useState(false)
  const [qualifying, setQualifying] = useState(false)

  // Relative to the URL, not the route tree: "..", by route, would leave the organization area.
  const back = (
    <Link to=".." relative="path" className={buttonClass({ variant: 'secondary' })}>
      <ArrowLeft className="size-4" aria-hidden />Voltar à organização
    </Link>
  )
  // FR21: the scope is not about one control, so the question carries no framework, control id or version. The
  // message shown on failure is the backend's own, in Portuguese (errorMessage), not the technical one.
  const ask = async (question: string): Promise<AssistantAnswer> => {
    try {
      return await api<AssistantAnswer>('/ai/assistant/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      })
    } catch (error) {
      throw new Error(errorMessage(error), { cause: error })
    }
  }
  const header = (
    <PageHeader title={TITLE} subtitle={SUBTITLE} actions={
      <>
        {can('assistant', 'ask') && <LegalAssistant onAsk={ask} />}
        {back}
      </>
    } />
  )

  if (scope.isPending) {
    return <>{header}<SkeletonRows rows={6} label="A carregar o âmbito regulatório…" /></>
  }
  if (scope.isError) {
    return (
      <>
        {header}
        {isNotRegistered(scope.error) ? (
          <EmptyState title="Ainda sem dados da organização">
            Os dados da sua organização ainda não foram registados. Sem eles não é possível ver o âmbito regulatório.
          </EmptyState>
        ) : (
          <ErrorState error={scope.error} onRetry={() => void scope.refetch()} />
        )}
      </>
    )
  }

  const data = scope.data
  const nothingYet = !data.answers && !data.qualification

  if (editing || (nothingYet && canEdit)) {
    return (
      <>
        {header}
        <ScopeQuestions key={data.answers?.version ?? 'new'} scope={data} onSaved={() => setEditing(false)}
          onCancel={nothingYet ? undefined : () => setEditing(false)} />
      </>
    )
  }

  if (nothingYet) {
    return (
      <>
        {header}
        <EmptyState icon={<Scale className="size-5" aria-hidden />} title="Ainda sem respostas">
          O Responsável designado ainda não respondeu às perguntas sobre a empresa.
        </EmptyState>
      </>
    )
  }

  return (
    <>
      {header}
      <ScopeResult scope={data} canEdit={canEdit} onEditAnswers={() => setEditing(true)}
        onRegisterQualification={() => setQualifying(true)} />
      {/* Keyed by version: after a conflict, the reloaded qualification starts the form again. */}
      {qualifying && (
        <QualificationModal key={data.qualification?.version ?? 'new'} current={data.qualification}
          suggested={data.result?.nis2Classification ?? null} onClose={() => setQualifying(false)} />
      )}
    </>
  )
}
