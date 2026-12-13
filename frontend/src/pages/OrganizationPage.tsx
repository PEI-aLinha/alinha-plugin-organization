import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Building2, Scale } from 'lucide-react'
import type { ApiResponse } from '@alinha/api-client'
import { ApiError, formatCurrency, formatNumber, useApiQuery } from '@alinha/plugin-sdk'
import { Card, EmptyState, ErrorState, PageHeader, SkeletonRows, buttonClass } from '@alinha/ui'
import { sectorLabel } from '../registration/sectors'
import { ConsultantCard } from '../consultant/ConsultantCard'
import { groupDigits } from '../format'
import { PageAi, type AiQuestion } from '../shared/PageAi'
import { DomainEditor } from './DomainEditor'

type OrganizationProfile = NonNullable<ApiResponse<'/api/organization/profile'>>

const TITLE = 'Organização'

const AI_QUESTIONS: readonly [AiQuestion, ...AiQuestion[]] = [
  { label: 'Os dados estão completos?', question: 'Olhando para os dados registados da minha organização (setor, dimensão, serviços e contactos), há algo que pareça em falta ou que valha a pena confirmar?' },
  { label: 'Porque importam estes dados?', question: 'Explica-me, em linguagem simples, como o setor e a dimensão da minha organização influenciam as leis de cibersegurança que se aplicam.' },
]

/** The backend's 404 for an organization that has not registered its profile yet; any other 404 is a fault. */
const isNotRegistered = (error: unknown) =>
  error instanceof ApiError && error.status === 404 && error.problem?.code === 'ORGANIZATION_NOT_REGISTERED'

export function OrganizationPage() {
  const profile = useApiQuery<OrganizationProfile>(['organization', 'profile'], '/organization/profile')

  if (profile.isPending) {
    return (
      <>
        <PageHeader title={TITLE} />
        <SkeletonRows rows={6} label="A carregar os dados da organização…" />
      </>
    )
  }

  if (profile.isError) {
    return (
      <>
        <PageHeader title={TITLE} />
        {isNotRegistered(profile.error) ? (
          <EmptyState icon={<Building2 className="size-5" aria-hidden />} title="Ainda sem dados da organização">
            Os dados da sua organização ainda não foram registados. Assim que estiverem preenchidos, aparecem aqui.
          </EmptyState>
        ) : (
          <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
        )}
      </>
    )
  }

  return (
    <>
      <PageHeader title={TITLE} subtitle={profile.data.name} actions={(
        // Relative to this route (`organization`): /org/<slug>/organization/scope.
        <Link to="scope" className={buttonClass({ variant: 'secondary' })}>
          <Scale className="size-4" aria-hidden />Ver o âmbito regulatório
        </Link>
      )} />
      <PageAi questions={AI_QUESTIONS} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <ProfileCard profile={profile.data} />
        <ConsultantCard className="self-start" />
      </div>
    </>
  )
}

function ProfileCard({ profile }: { profile: OrganizationProfile }) {
  const { address, contacts, permanentContact } = profile
  return (
    <Card>
      <dl className="grid gap-x-8 gap-y-4 md:grid-cols-2">
        <Field label="NIF">{groupDigits(profile.nif)}</Field>
        <Field label="CAE">{profile.cae}</Field>
        <Field label="Setor">{sectorLabel(profile.sector, profile.subsector)}</Field>
        <Field label="O que a organização faz">{profile.services}</Field>
        <Field label="Nº de trabalhadores">{formatNumber(profile.employees)}</Field>
        <Field label="Volume de negócios anual">{formatCurrency(profile.turnover)}</Field>
        <Field label="Morada">
          {address.street}
          <br />
          {address.postalCode} {address.city}
        </Field>
        <Field label="Contactos gerais">
          {groupDigits(contacts.phone)}
          <br />
          <a href={`mailto:${contacts.email}`} className="text-brand hover:underline">{contacts.email}</a>
        </Field>
        <Field label="Contacto permanente">
          {permanentContact.name}
          <br />
          {groupDigits(permanentContact.phone)}
        </Field>
        <Field label="Domínio (site e email)">
          <DomainEditor profile={profile} />
        </Field>
      </dl>
    </Card>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-[0.8125rem] text-muted">{label}</dt>
      <dd className="text-[0.9375rem]">{children}</dd>
    </div>
  )
}
