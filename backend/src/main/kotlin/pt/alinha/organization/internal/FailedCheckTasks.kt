package pt.alinha.organization.internal

import org.springframework.stereotype.Service
import pt.alinha.core.tenant.TenantMembership
import pt.alinha.organization.api.TaskApi
import pt.alinha.organization.api.TaskAssignment
import pt.alinha.organization.api.TaskStatus
import pt.alinha.pluginapi.EvidenceDescription
import java.time.Clock
import java.time.LocalDate
import java.time.ZoneId

/** Task type of a failed provider check: prefixed with this plugin, as [TaskAssignment.type] asks. */
internal const val FAILED_CHECK_TYPE = "organization-failed-check"
private const val FAILED_CHECK_LABEL = "Verificação falhada"

/** Days the Designated Officer has to fix a failed check before the task is overdue. */
internal const val FIX_WITHIN_DAYS = 14L

private const val MAX_TITLE = 200
private const val TITLE_PREFIX = "Corrigir: "
private val LISBON = ZoneId.of("Europe/Lisbon")

/**
 * A failed check of a provider (a repository without protected branches, a domain without DMARC) becomes one task
 * for the organization's Designated Officer, due in [FIX_WITHIN_DAYS] days, with a link to the integration page that
 * says how to fix it. When the check passes again the task closes itself. This only proposes work: nothing is changed
 * in the organization's systems, and the compliance status still comes from the Compliance Engine.
 *
 * One task per `provider:subject:check` (the same failure collected again changes nothing, so the due date does not
 * move); a failure that returns after being fixed gets a new task. Without a Designated Officer there is nobody to ask.
 */
@Service
class FailedCheckTasks(
    private val tasks: TaskApi,
    private val members: TenantMembership,
    private val clock: Clock = Clock.system(LISBON),
) {
    /** Reads and writes the current tenant: call it as the tenant, inside a transaction. */
    fun sync(provider: String, description: EvidenceDescription) {
        val reference = "$provider:${description.subject}:${description.check}"
        if (!description.failed) {
            tasks.complete(FAILED_CHECK_TYPE, reference)
            return
        }
        val open = tasks.tasks(FAILED_CHECK_TYPE).any { it.reference == reference && it.status == TaskStatus.OPEN }
        if (open) return
        val responsible = members.members().firstOrNull { it.role == "responsible" } ?: return
        tasks.assign(
            TaskAssignment(
                type = FAILED_CHECK_TYPE,
                typeLabel = FAILED_CHECK_LABEL,
                reference = reference,
                title = titleOf(description),
                assigneeId = responsible.subject,
                dueDate = LocalDate.now(clock).plusDays(FIX_WITHIN_DAYS),
                link = "integrations/$provider",
            ),
        )
    }

    private fun titleOf(description: EvidenceDescription): String {
        val what = description.what?.takeIf { it.isNotBlank() } ?: "${description.check} em ${description.subject}"
        return (TITLE_PREFIX + what).take(MAX_TITLE)
    }
}
