import { ShieldCheck } from 'lucide-react'
import { errorMessage, formatDate, useApiMutation, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { Badge, Button, Card, useToast } from '@alinha/ui'
import { TEAM_KEY, type AccessReview } from './types'

const PATH = '/organization/access-review'
const KEY = [...TEAM_KEY, 'access-review']

const people = (n: number) => (n === 1 ? '1 pessoa' : `${n} pessoas`)

/**
 * The periodic review of who has access: every three months the Designated Officer confirms that the people on the
 * team are the right ones (what an auditor asks for as "access review"). Confirming only records it, in the audit
 * trail too; removing someone is done in the table above. Hidden when the review cannot be read, so a failure here
 * never hides the team.
 */
export function AccessReviewCard() {
  const { can } = useHost()
  const toast = useToast()
  const review = useApiQuery<AccessReview>(KEY, PATH)
  const confirm = useApiMutation<void, AccessReview>({
    path: PATH,
    invalidates: [KEY],
    onSuccess: () => toast.show('Revisão de acessos registada.', 'success'),
    onError: (error) => toast.show(errorMessage(error), 'error'),
  })
  if (!review.data) return null

  const { lastReviewedAt, nextDueOn, due, members } = review.data
  return (
    <Card className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-ink-soft" aria-hidden />
        <div className="flex flex-col gap-0.5">
          <p className="flex items-center gap-2 font-semibold text-ink">
            Revisão de acessos
            <Badge tone={due ? 'dark' : 'signal'}>{due ? 'Por fazer' : 'Em dia'}</Badge>
          </p>
          {lastReviewedAt && members !== null ? (
            <p className="text-[0.8125rem] text-ink-soft">
              Última revisão a {formatDate(lastReviewedAt)}, com {people(members)}.
              {nextDueOn && !due && <> Próxima revisão até {formatDate(nextDueOn)}.</>}
            </p>
          ) : (
            <p className="text-[0.8125rem] text-ink-soft">Ainda não confirmou quem tem acesso.</p>
          )}
          {lastReviewedAt && due && <p className="text-[0.8125rem] text-ink-soft">A revisão está em atraso.</p>}
        </div>
      </div>
      {due && can('member', 'manage') && (
        <Button variant="secondary" onClick={() => confirm.mutate()} loading={confirm.isPending}>Confirmar acessos</Button>
      )}
    </Card>
  )
}
