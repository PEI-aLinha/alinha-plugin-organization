package pt.alinha.organization.internal

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.tenant.IssuedInvitation
import pt.alinha.core.tenant.PendingInvitation
import pt.alinha.core.tenant.TenantMember
import pt.alinha.core.tenant.TenantMembership
import pt.alinha.organization.api.AnalystInvitation
import pt.alinha.organization.api.InvitationMailer
import pt.alinha.organization.api.OrganizationApi
import java.time.Instant
import java.util.UUID

class AlreadyMemberException : RuntimeException("Already a member of this organization")

/**
 * What an invitee sees before accepting (organization#38): the organization and who invited them. Either name is
 * null when it cannot be told (no profile yet, the inviter's account is gone, the identity provider is down).
 */
data class InvitationPreviewView(val organizationName: String?, val invitedByName: String?, val expiresAt: Instant)

/**
 * The organization's team (organization#6, FR05, US12): who has an account in it, and the analysts invited to join.
 * The core owns the invitation secrets and the identity changes (ADR 0007, `TenantMembership`); this plugin owns the
 * endpoints and who may call them (`member:read`, `member:manage`, `invitation:accept`).
 *
 * Not @Transactional: each `TenantMembership` call opens its own transaction, with its audit entry, and some of them
 * call the identity provider, which must not happen inside a transaction of ours. The one transaction of our own is
 * short and comes after the invitation's has committed: it only lets the [InvitationMailer] queue the e-mail.
 */
@Service
class MembersService(
    private val membership: TenantMembership,
    private val organizations: OrganizationApi,
    private val users: UserDirectory,
    private val mailer: ObjectProvider<InvitationMailer>,
    private val tx: TransactionTemplate,
) {
    private val log = LoggerFactory.getLogger(javaClass)

    fun members(): List<TenantMember> = membership.members()

    fun pendingInvitations(): List<PendingInvitation> = membership.pendingInvitations()

    /**
     * Refuses an email that already has an account here: the invitation could never be accepted (ADR 0007). A friendly
     * check, not the guarantee: someone who joins between the two calls still cannot accept, because the core refuses
     * an account that is already in an organization (`ORGANIZATION_ALREADY_EXISTS`). The core normalizes the email too.
     */
    fun invite(email: String): IssuedInvitation {
        val normalized = email.trim().lowercase()
        if (membership.members().any { it.email?.lowercase() == normalized }) throw AlreadyMemberException()
        val invitation = membership.invite(email)
        sendEmail(invitation)
        return invitation
    }

    /**
     * Queues the invitation e-mail after the invitation has committed, so a failure here never undoes it: the link is
     * still shown to the inviter. Logs only the id and the exception's class, since the message may quote the secret
     * and the e-mail address is personal data.
     */
    private fun sendEmail(invitation: IssuedInvitation) {
        try {
            tx.executeWithoutResult {
                mailer.ifAvailable?.send(
                    AnalystInvitation(invitation.id, invitation.email, invitation.token, invitation.expiresAt),
                )
            }
        } catch (e: RuntimeException) {
            log.warn("Could not queue the e-mail of invitation {}: {}", invitation.id, e.javaClass.simpleName)
        }
    }

    fun revokeInvitation(id: UUID) = membership.revokeInvitation(id)

    fun removeAnalyst(subject: String) = membership.removeAnalyst(subject)

    /** Read as the invitation's organization, which the core switches to after checking the invitee (organization#38). */
    fun preview(token: String): InvitationPreviewView = membership.previewForCurrentUser(token) { invitation ->
        InvitationPreviewView(organizations.currentProfile()?.name, inviterName(invitation.invitedBy), invitation.expiresAt)
    }

    /**
     * The inviter's name, or null rather than failing the page: the invitation itself is still good. Any failure of the
     * directory counts, not only the identity provider's 503: the name is a nicety, the preview is not.
     */
    private fun inviterName(subject: String): String? = try {
        users.names(listOf(subject))[subject]?.takeIf { it.kind == DisplayNameKind.PERSON }?.name
    } catch (e: RuntimeException) {
        log.warn("Could not name the inviter of an invitation: {}", e.toString())
        null
    }

    fun accept(token: String) {
        membership.acceptForCurrentUser(token)
    }
}
