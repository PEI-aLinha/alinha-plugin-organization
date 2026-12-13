import { useState } from 'react'
import { Link } from 'react-router'
import { ClipboardList, UserPlus, Users } from 'lucide-react'
import { errorMessage, formatDate, useApiMutation, useApiQuery, useHost } from '@alinha/plugin-sdk'
import { Avatar, Badge, Button, buttonClass, Card, DataTable, EmptyState, ErrorState, initialsOf, Modal, PageHeader, Pager, SkeletonRows, usePaneMode, useToast, type ColumnDef } from '@alinha/ui'
import { PaneMore } from '../shared/PaneMore'
import { PageAi, type AiQuestion } from '../shared/PageAi'
import { useServerPage } from '../shared/paging'
import { AccessReviewCard } from './AccessReviewCard'
import { AssignedTasks } from './AssignedTasks'
import { InviteModal } from './InviteModal'
import { ROLE_LABEL, TEAM_KEY, type Invitation, type Member } from './types'

type Confirm = { kind: 'remove'; member: Member } | { kind: 'cancel'; invitation: Invitation }

const MEMBERS_PAGE_SIZE = 20

const AI_QUESTIONS: readonly [AiQuestion, ...AiQuestion[]] = [
  { label: 'Rever a equipa com IA', question: 'Olhando para a equipa da minha organização, há alguma situação que devo rever? Por exemplo convites por aceitar, acessos que já não fazem sentido ou pessoas sem tarefas.' },
  { label: 'Quem faz o quê?', question: 'Explica-me, em poucas frases e em linguagem simples, quem está na minha equipa, que papel tem cada pessoa e que tarefas lhe estão atribuídas.' },
]

/** The Designated Officer's team page (organization#6, FR05, US12): members and pending invitations. */
export function TeamPage() {
  const { can, user } = useHost()
  const manage = can('member', 'manage')
  // The table only shows members, so it reads one server page at a time (`?page=&pageSize=`). There is no search on
  // this page, so nothing here filters a page client-side.
  const { query: members, data: membersPage, page: membersPageIndex, setPage: setMembersPage } =
    useServerPage<Member>([...TEAM_KEY, 'members'], '/organization/members', MEMBERS_PAGE_SIZE)
  const invitations = useApiQuery<Invitation[]>([...TEAM_KEY, 'invitations'], '/organization/invitations')
  const [inviting, setInviting] = useState<{ email?: string } | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const inPane = usePaneMode()

  // Questions are handed out on the assessment's own pages (assessment#4); this only leads there. A link, so the two
  // plugins stay apart: without the assessment plugin nobody holds `assessment:delegate`.
  // Only one page of members is loaded: with more than a page, an analyst may be on another one, so the link stays.
  const pageMembers = membersPage?.items ?? []
  const hasMorePages = (membersPage?.total ?? 0) > MEMBERS_PAGE_SIZE
  const canAssign = can('assessment', 'delegate') && (hasMorePages || pageMembers.some((m) => m.role === 'analyst'))
  const header = (
    <PageHeader title="Equipa" subtitle="Quem trabalha consigo no aLinha."
      actions={(manage || canAssign) && (
        <>
          {canAssign && (
            <Link to="../assessment?delegate=1" relative="path" className={buttonClass({ variant: 'secondary' })}>
              <ClipboardList className="size-4" aria-hidden />Atribuir perguntas
            </Link>
          )}
          {manage && (
            <Button icon={<UserPlus className="size-4" aria-hidden />} onClick={() => setInviting({})}>Convidar analista</Button>
          )}
        </>
      )} />
  )

  if (members.isError || invitations.isError) {
    const failed = members.isError ? members : invitations
    return <>{header}<ErrorState error={failed.error} onRetry={() => void failed.refetch()} /></>
  }
  if (!membersPage || invitations.isPending) {
    return <>{header}<SkeletonRows rows={4} label="A carregar a equipa…" /></>
  }

  const noAnalysts = !hasMorePages && !pageMembers.some((m) => m.role === 'analyst')
  return (
    <>
      {header}
      <PageAi questions={AI_QUESTIONS} />
      <AccessReviewCard />
      <section aria-labelledby="team-members" className="flex flex-col gap-3">
        <h2 id="team-members" className="section-title">Membros</h2>
        {inPane ? (
          <ul role="list" aria-label="Membros da organização" className="divide-y divide-line-soft rounded-[14px] border border-line-soft bg-paper">
            {membersPage.items.map((m) => (
              <PaneMemberRow key={m.id} member={m} me={m.id === user?.id}
                onRemove={manage && m.role === 'analyst' ? () => setConfirm({ kind: 'remove', member: m }) : undefined} />
            ))}
          </ul>
        ) : (
        <DataTable data={membersPage.items} columns={memberColumns(user?.id, manage, (member) => setConfirm({ kind: 'remove', member }))}
          getRowId={(m) => m.id} caption="Membros da organização"
          renderCard={(m) => <MemberCard member={m} me={m.id === user?.id} onRemove={manage && m.role === 'analyst' ? () => setConfirm({ kind: 'remove', member: m }) : undefined} />} />
        )}
        <Pager page={membersPageIndex} pageSize={MEMBERS_PAGE_SIZE} total={membersPage.total} onPage={setMembersPage} className="rounded-lg border" />
        {noAnalysts && invitations.data.length === 0 && (
          <EmptyState icon={<Users className="size-5" aria-hidden />} title="Ainda sem analistas" headingLevel={3}>
            Convide quem o ajuda com a cibersegurança, da sua equipa ou de fora. Cada analista vê só as tarefas que
            lhe atribuir.
          </EmptyState>
        )}
      </section>

      {invitations.data.length > 0 && (
        <section aria-labelledby="team-invitations" className="mt-8 flex flex-col gap-3">
          <h2 id="team-invitations" className="section-title">Convites pendentes</h2>
          {inPane ? (
            <ul role="list" aria-label="Convites pendentes" className="divide-y divide-line-soft rounded-[14px] border border-line-soft bg-paper">
              {invitations.data.map((inv) => (
                <li key={inv.id} className="flex items-start justify-between gap-2 px-3 py-2">
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-[0.875rem] font-semibold text-ink">{inv.email}</span>
                    <span className="text-[0.75rem] text-muted">{inv.expired ? 'Expirou' : `Válido até ${formatDate(inv.expiresAt)}`}</span>
                  </div>
                  {manage && (
                    <PaneMore summary="…" label={`Opções do convite a ${inv.email}`} className="shrink-0">
                      <Button variant="secondary" size="sm" onClick={() => setInviting({ email: inv.email })}
                        aria-label={`Reenviar o convite a ${inv.email}`}>Reenviar</Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirm({ kind: 'cancel', invitation: inv })}
                        aria-label={`Cancelar o convite a ${inv.email}`}>Cancelar convite</Button>
                    </PaneMore>
                  )}
                </li>
              ))}
            </ul>
          ) : (
          <Card>
            <ul role="list" aria-label="Convites pendentes" className="flex flex-col divide-y divide-line-soft">
              {invitations.data.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 flex-col">
                    <span className="font-semibold text-ink">{inv.email}</span>
                    <span className="text-[0.8125rem] text-ink-soft">
                      {inv.expired ? 'Expirou' : `Válido até ${formatDate(inv.expiresAt)}`}
                    </span>
                  </div>
                  {manage && (
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setInviting({ email: inv.email })}
                        aria-label={`Reenviar o convite a ${inv.email}`}>Reenviar</Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirm({ kind: 'cancel', invitation: inv })}
                        aria-label={`Cancelar o convite a ${inv.email}`}>Cancelar convite</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          )}
        </section>
      )}

      {can('task', 'manage') && <AssignedTasks />}

      {inviting && <InviteModal initialEmail={inviting.email} onClose={() => setInviting(null)} />}
      {confirm && <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />}
    </>
  )
}

const displayName = (m: Member) => m.name ?? m.email ?? 'Sem nome'

/** The person: initials, name ("(você)" for the one signed in) and e-mail. */
function Person({ member, me }: { member: Member; me: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar initials={initialsOf(displayName(member))} size={36} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-semibold text-ink">
          {displayName(member)}{me && <span className="font-normal text-ink-soft"> (você)</span>}
        </span>
        {member.name && member.email && <span className="truncate text-[0.8125rem] text-ink-soft">{member.email}</span>}
      </span>
    </span>
  )
}

const RoleBadge = ({ member }: { member: Member }) =>
  <Badge tone={member.role === 'responsible' ? 'dark' : 'neutral'}>{ROLE_LABEL[member.role]}</Badge>

/**
 * Members as in the prototype (organization#42): who, role, status and, for whoever manages the team, removing an
 * analyst. Everyone listed has accepted, so the status is "Ativo"; pending people are in the invitations below.
 */
function memberColumns(myId: string | undefined, manage: boolean, onRemove: (m: Member) => void): ColumnDef<Member>[] {
  return [
    { id: 'person', header: 'Pessoa', enableSorting: false, cell: ({ row }) => <Person member={row.original} me={row.original.id === myId} /> },
    { id: 'role', header: 'Papel', enableSorting: false, meta: { width: 200 }, cell: ({ row }) => <RoleBadge member={row.original} /> },
    { id: 'status', header: 'Estado', enableSorting: false, meta: { width: 120 }, cell: () => <Badge tone="signal">Ativo</Badge> },
    {
      id: 'actions', header: '', enableSorting: false, meta: { width: 120 },
      cell: ({ row }) => manage && row.original.role === 'analyst' && (
        <Button variant="ghost" size="sm" onClick={() => onRemove(row.original)} aria-label={`Remover ${displayName(row.original)}`}>Remover</Button>
      ),
    },
  ]
}

/** A member beside the chat: one dense row, name · role on the first line, e-mail muted, «Remover» behind «…». */
function PaneMemberRow({ member, me, onRemove }: { member: Member; me: boolean; onRemove?: () => void }) {
  return (
    <li className="flex items-center gap-2.5 px-3 py-2">
      <Avatar initials={initialsOf(displayName(member))} size={28} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5 text-[0.875rem] font-semibold text-ink">
          <span className="truncate">{displayName(member)}{me && <span className="font-normal text-ink-soft"> (você)</span>}</span>
          <span aria-hidden className="text-muted">·</span>
          <RoleBadge member={member} />
        </span>
        {member.name && member.email && <span className="truncate text-[0.75rem] text-muted">{member.email}</span>}
      </div>
      {onRemove && (
        <PaneMore summary="…" label={`Opções de ${displayName(member)}`} className="shrink-0">
          <Button variant="ghost" size="sm" onClick={onRemove} aria-label={`Remover ${displayName(member)}`}>Remover</Button>
        </PaneMore>
      )}
    </li>
  )
}

function MemberCard({ member, me, onRemove }: { member: Member; me: boolean; onRemove?: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Person member={member} me={me} />
      <span className="flex items-center gap-2">
        <RoleBadge member={member} />
        {onRemove && <Button variant="ghost" size="sm" onClick={onRemove} aria-label={`Remover ${displayName(member)}`}>Remover</Button>}
      </span>
    </div>
  )
}

function ConfirmModal({ confirm, onClose }: { confirm: Confirm; onClose: () => void }) {
  const toast = useToast()
  const action = useApiMutation<void, unknown>({
    method: 'DELETE',
    path: confirm.kind === 'remove'
      ? `/organization/members/${encodeURIComponent(confirm.member.id)}`
      : `/organization/invitations/${encodeURIComponent(confirm.invitation.id)}`,
    invalidates: [[...TEAM_KEY]],
    onSuccess: () => {
      toast.show(confirm.kind === 'remove' ? 'Pessoa removida da equipa.' : 'Convite cancelado.', 'success')
      onClose()
    },
  })
  const who = confirm.kind === 'remove' ? (confirm.member.name ?? confirm.member.email ?? 'esta pessoa') : confirm.invitation.email
  return (
    <Modal open onOpenChange={(open) => !open && onClose()}
      title={confirm.kind === 'remove' ? `Remover ${who}?` : 'Cancelar o convite?'}
      description={confirm.kind === 'remove'
        ? `${who} deixa de ter acesso à organização. O que já registou fica guardado.`
        : `O link enviado a ${who} deixa de funcionar.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Voltar</Button>
          <Button variant="danger" loading={action.isPending} onClick={() => action.mutate(undefined)}>
            {confirm.kind === 'remove' ? 'Remover da equipa' : 'Cancelar convite'}
          </Button>
        </>
      }>
      {action.isError && <p role="alert" className="text-[0.8125rem] font-semibold text-danger">{errorMessage(action.error)}</p>}
    </Modal>
  )
}
