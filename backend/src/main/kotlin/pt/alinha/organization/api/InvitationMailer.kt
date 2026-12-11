package pt.alinha.organization.api

import java.time.Instant
import java.util.UUID

/** What the invitation e-mail needs. [token] is the secret of the link: never log, audit or store it. */
class AnalystInvitation(val id: UUID, val email: String, val token: String, val expiresAt: Instant) {
    override fun toString() = "AnalystInvitation(id=$id)" // no token, no e-mail (personal data)
}

/**
 * Sends a new analyst invitation's e-mail (FR05, ADR 0007). Implemented by the notifications plugin, which depends on
 * this one, so this plugin injects it with ObjectProvider and sends nothing when it is absent.
 * Called inside a transaction of the invitation's tenant; the implementation queues the e-mail in it.
 */
interface InvitationMailer {
    fun send(invitation: AnalystInvitation)
}
