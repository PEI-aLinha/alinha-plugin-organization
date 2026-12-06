import { useId } from 'react'
import { Mail, Phone } from 'lucide-react'
import { useApiQuery } from '@alinha/plugin-sdk'
import { Avatar, Card, cn, Eyebrow, initialsOf, Skeleton } from '@alinha/ui'
import { groupDigits, telHref } from '../format'

/** One consultant as `GET /api/organization/consultants` answers (organization#36). */
export interface Consultant {
  name: string | null
  email: string | null
  emergencyPhone: string | null
}

/**
 * The organization's consultants (US01), each with the phone to call in an emergency (FR34). Shown to every member: in
 * an incident anyone in the company may need it. While no consultant is assigned yet, it says so.
 */
export function ConsultantCard({ className }: { className?: string }) {
  const consultants = useApiQuery<Consultant[]>(['organization', 'consultants'], '/organization/consultants')
  const titleId = useId()
  if (consultants.isPending) return <Card className={className}><Skeleton className="h-24" /></Card>
  // A failure here must not take the page down: the card says how to get help without the details.
  if (consultants.isError) {
    return (
      <Card aria-labelledby={titleId} className={cn('flex flex-col gap-1.5', className)}>
        <Eyebrow><span id={titleId}>O seu consultor</span></Eyebrow>
        <p className="text-[0.8125rem] text-ink-soft">Não foi possível mostrar o contacto agora. Tente de novo dentro de momentos.</p>
      </Card>
    )
  }
  if (consultants.data.length === 0) {
    return (
      <Card aria-labelledby={titleId} className={cn('flex flex-col gap-1.5', className)}>
        <Eyebrow><span id={titleId}>O seu consultor</span></Eyebrow>
        <p className="text-[0.8125rem] text-ink-soft">Estamos a atribuir-lhe um consultor. Recebe um email quando estiver atribuído.</p>
      </Card>
    )
  }
  return (
    <Card aria-labelledby={titleId} className={cn('flex flex-col gap-3', className)}>
      <Eyebrow><span id={titleId}>{consultants.data.length > 1 ? 'Os seus consultores' : 'O seu consultor'}</span></Eyebrow>
      <ul className="flex flex-col gap-4">
        {consultants.data.map((consultant, index) => <ConsultantEntry key={consultant.email ?? `sem-email-${index}`} consultant={consultant} />)}
      </ul>
    </Card>
  )
}

/** One consultant: name, e-mail and emergency phone, leaving out what they have not got. */
function ConsultantEntry({ consultant }: { consultant: Consultant }) {
  const name = consultant.name ?? 'O seu consultor'
  return (
    <li className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Avatar initials={initialsOf(name)} size={40} tone="dark" />
        <div className="min-w-0">
          <p className="truncate text-[1.125rem] font-extrabold leading-tight">{name}</p>
          <p className="text-[0.8125rem] text-ink-soft">Consultoria aLinha</p>
        </div>
      </div>
      <address className="flex flex-col gap-1.5 text-[0.8125rem] not-italic">
        {consultant.email && (
          <a href={`mailto:${consultant.email}`} className="flex items-center gap-2 font-semibold text-brand hover:underline">
            <Mail className="size-4 shrink-0" aria-hidden /><span className="truncate">{consultant.email}</span>
          </a>
        )}
        {consultant.emergencyPhone && (
          <a href={telHref(consultant.emergencyPhone)} className="flex items-center gap-2 font-semibold text-brand hover:underline">
            <Phone className="size-4 shrink-0" aria-hidden />{groupDigits(consultant.emergencyPhone)}
            <span className="font-normal text-ink-soft">· também para emergências</span>
          </a>
        )}
      </address>
    </li>
  )
}
