import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import { MailOpen } from 'lucide-react'
import { ApiError, errorMessage, useApiMutation, useHost } from '@alinha/plugin-sdk'
import { Button, Card, EmptyState } from '@alinha/ui'
import { tooManyAttemptsMessage, useRetryWait } from '../shared/retryWait'

/**
 * `/onboarding/invitation#<token>`: a new account joins the organization that invited it (organization#6, ADR 0007).
 * The person already created their account (Keycloak registration, verified email and MFA); the shell kept this
 * address across the login. After joining, `reauthenticate()` gets the new session and the shell leaves the
 * onboarding for the organization.
 */
export function AcceptInvitationPage() {
  const { hash } = useLocation()
  const { reauthenticate } = useHost()
  const token = safeDecode(hash.replace(/^#/, '')).trim()
  const [refreshError, setRefreshError] = useState<unknown>(null)
  const preview = useInvitationPreview(token)
  const accept = useApiMutation<{ token: string }, void>({
    path: '/organization/invitations/accept',
    onSuccess: async () => {
      try {
        await reauthenticate()
      } catch (e) {
        setRefreshError(e)
      }
    },
  })
  // After too many attempts, the button stays off until the server's Retry-After has passed (alinha#220).
  const waitLeft = useRetryWait(accept.error)

  let content
  if (!token) {
    content = (
      <EmptyState icon={<MailOpen className="size-5" aria-hidden />} title="Este link de convite não está completo" headingLevel={1}>
        Abra outra vez o link que recebeu, sem o alterar. Se não funcionar, peça um convite novo a quem o enviou.
      </EmptyState>
    )
  } else {
    const acceptFailure = accept.isError ? tooManyAttemptsMessage(accept.error, waitLeft) ?? acceptError(accept.error) : null
    const error = acceptFailure ?? (refreshError ? errorMessage(refreshError) : null)
    content = (
      <Card className="flex flex-col gap-5 px-7 py-7 max-md:px-5">
        <header className="flex flex-col gap-2">
          <h1 className="text-[1.875rem] font-extrabold title-tight">Juntar-se à equipa</h1>
          <p className="text-[1rem] text-ink-soft">
            {invitationText(preview.data)} Como analista, vê só as tarefas que lhe forem atribuídas.
          </p>
        </header>
        {error && <p role="alert" className="rounded-[10px] bg-risk-high px-3.5 py-2.5 text-[0.8125rem] font-semibold text-risk-high-ink">{error}</p>}
        <div>
          {/* The wait is for accepting only: retrying the session refresh is not rate limited. */}
          <Button loading={accept.isPending} disabled={(accept.isSuccess && !refreshError) || (!refreshError && waitLeft > 0)}
            onClick={() => (refreshError ? void retryRefresh() : accept.mutate({ token }))}>
            {refreshError ? 'Tentar de novo' : 'Aceitar convite'}
          </Button>
        </div>
      </Card>
    )
  }

  async function retryRefresh() {
    setRefreshError(null)
    try {
      await reauthenticate()
    } catch (e) {
      setRefreshError(e)
    }
  }

  // Only the content: the shell's onboarding layout draws the logo, the <main id="conteudo"> and the skip link (#38).
  return <div className="mx-auto flex w-full max-w-[640px] flex-col gap-7">{content}</div>
}

type InvitationPreview = { organizationName: string | null; invitedByName: string | null; expiresAt: string }

/**
 * Who invited the person and to which organization (organization#38). The token goes in the body, never in the URL,
 * but it is part of the query key: another invitation link in the same session must not show the first organization.
 * A failure here is not shown: the page falls back to a generic sentence, and accepting gives the real reason.
 */
function useInvitationPreview(token: string) {
  const { api } = useHost()
  return useQuery<InvitationPreview>({
    queryKey: ['organization', 'invitation-preview', token],
    enabled: !!token,
    retry: false,
    staleTime: Infinity,
    queryFn: () => api<InvitationPreview>('/organization/invitations/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    }),
  })
}

/** "Rui Santos convidou-o para trabalhar como analista na Componentes Águeda, Lda., no aLinha." with what is known. */
export function invitationText(preview: InvitationPreview | undefined): string {
  const where = preview?.organizationName ? `na ${preview.organizationName}` : 'numa organização'
  return preview?.invitedByName
    ? `${preview.invitedByName} convidou-o para trabalhar como analista ${where}, no aLinha.`
    : `Foi convidado para trabalhar como analista ${where}, no aLinha.`
}

/**
 * A 403 without a `code` means the account cannot accept at all: usually its email is not verified yet (the contract
 * lists the cases). Say what to do instead of the generic "no permission".
 */
export const CANNOT_ACCEPT =
  'Esta conta ainda não pode aceitar convites. Confirme o seu email, entre de novo e volte a abrir este link.'

function acceptError(error: unknown): string {
  if (error instanceof ApiError && error.status === 403 && !error.problem?.code) return CANNOT_ACCEPT
  return errorMessage(error)
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return ''
  }
}
