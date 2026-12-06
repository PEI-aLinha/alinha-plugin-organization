package pt.alinha.organization.internal

import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import pt.alinha.core.tenant.ConsultantContacts

/**
 * One of the organization's consultants as the client sees them (organization#36, US01, FR34): who to call, and the
 * phone for an emergency. [name] is null when it cannot be told (the identity provider failed on the names only).
 */
data class ConsultantView(val name: String?, val email: String?, val emergencyPhone: String?)

/**
 * The current organization's consultants, from the core (the identity provider holds them). Personal data, read for
 * the screen and never stored or logged here (docs/events.md).
 */
@Service
class ConsultantsService(private val contacts: ConsultantContacts, private val users: UserDirectory) {
    private val log = LoggerFactory.getLogger(javaClass)

    /** Empty while the organization has no consultant yet ("Estamos a atribuir-lhe um consultor"). */
    fun consultants(): List<ConsultantView> {
        val found = contacts.consultants()
        if (found.isEmpty()) return emptyList()
        val names = namesOf(found.map { it.subject })
        return found.map { ConsultantView(names[it.subject], it.email, it.emergencyPhone) }
            .sortedWith(compareBy(nullsLast()) { it.name })
    }

    /**
     * The phone still shows when only the names fail, whatever the failure: the emergency contact matters more than
     * the name. A consultant the directory answers as removed is left unnamed rather than "Utilizador removido".
     */
    private fun namesOf(subjects: List<String>): Map<String, String> = try {
        users.names(subjects).filterValues { it.kind == DisplayNameKind.PERSON }.mapValues { it.value.name }
    } catch (e: RuntimeException) {
        log.warn("Could not name the organization's consultants: {}", e.toString())
        emptyMap()
    }
}
