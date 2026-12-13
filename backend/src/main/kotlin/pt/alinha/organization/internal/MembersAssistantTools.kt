package pt.alinha.organization.internal

import org.springframework.stereotype.Component
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantEntity
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.AssistantToolSpec
import pt.alinha.core.tenant.PendingInvitation
import pt.alinha.core.tenant.TenantContext
import pt.alinha.core.tenant.TenantMember
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private val MEMBER_MANAGE = AssistantPermissionSpec("member", "manage")
private const val ANALYST = "analyst"
private val ROLE_LABELS = mapOf("responsible" to "responsável designado", ANALYST to "analista")
private val LISBON_ZONE: ZoneId = ZoneId.of("Europe/Lisbon")
private val DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy").withZone(LISBON_ZONE)
private val MINUTE = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm").withZone(LISBON_ZONE)

/** `Ana (analista)`: the first name and the role, never the e-mail. A repeated one gets a number, so labels stay distinct. */
internal fun memberLabels(members: List<TenantMember>): Map<String, String> {
    val seen = HashMap<String, Int>()
    return members.associate { member ->
        val base = "${member.name?.trim()?.substringBefore(' ')?.ifEmpty { null } ?: "Membro"} (${ROLE_LABELS[member.role] ?: member.role})"
        val n = seen.merge(base, 1, Int::plus)!!
        member.subject to if (n == 1) base else "$base $n"
    }
}

/**
 * The team (ADR 0023), as `GET /api/organization/members` lists it to the Designated Officer (`member:manage`): first
 * name and role, never an e-mail, a NIF or a full name. The analysts are the records `remove-member` may name; the
 * Designated Officer cannot be removed, so is not offered.
 */
@Component
class ListMembersTool(private val members: MembersService, private val tenants: TenantContext) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "list_members",
        label = "A equipa",
        description = "Lists the people in this organization's team with their role (first name only, no contact data). " +
            "For the Designated Officer. Use it before proposing to remove a member.",
        permission = MEMBER_MANAGE,
    )

    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(MEMBER_MANAGE.resource, MEMBER_MANAGE.action) || !isCurrentTenant(tenants, caller)) return null
        val team = members.members()
        if (team.isEmpty()) return null
        val labels = memberLabels(team)
        return AssistantToolResult(
            listOf(AssistantFact("Membros da equipa", team.size.toString())) +
                team.map { AssistantFact(labels.getValue(it.subject), "função: ${ROLE_LABELS[it.role] ?: it.role}${memberIdSuffix(it)}") },
            team.filter { it.role == ANALYST }.map { AssistantEntity(MEMBER_ENTITY, it.subject, labels.getValue(it.subject)) },
        )
    }
}

/** Only analysts can be removed, so only they carry the id (`memberId`) the action needs. */
private fun memberIdSuffix(member: TenantMember) = if (member.role == ANALYST) "; id=${member.subject}" else ""

/** `Convite de 13/12/2026 14:05`: the e-mail is not shown (the page lists it, the assistant does not need it). */
internal fun invitationLabel(invitation: PendingInvitation) = "Convite de analista de ${MINUTE.format(invitation.createdAt)}"

/**
 * The pending invitations (ADR 0023), as `GET /api/organization/invitations` lists them (`member:manage`): when they were
 * sent and whether they expired, never the invitee's e-mail. They are the records `revoke-invitation` may name.
 */
@Component
class ListInvitationsTool(private val members: MembersService, private val tenants: TenantContext) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "list_invitations",
        label = "Convites pendentes",
        description = "Lists the pending invitations to join the team, with when they were sent and whether they expired " +
            "(no e-mail addresses). For the Designated Officer. Use it before proposing to cancel an invitation.",
        permission = MEMBER_MANAGE,
    )

    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(MEMBER_MANAGE.resource, MEMBER_MANAGE.action) || !isCurrentTenant(tenants, caller)) return null
        val pending = members.pendingInvitations()
        if (pending.isEmpty()) return null
        return AssistantToolResult(
            listOf(AssistantFact("Convites pendentes", pending.size.toString())) + pending.map {
                AssistantFact(invitationLabel(it), "${state(it, Instant.now())}; válido até ${DAY.format(it.expiresAt)}; id=${it.id}")
            },
            pending.map { AssistantEntity(INVITATION_ENTITY, it.id.toString(), invitationLabel(it)) },
        )
    }

    private fun state(invitation: PendingInvitation, now: Instant) =
        if (invitation.expired || invitation.expiresAt.isBefore(now)) "expirado" else "por aceitar"
}
