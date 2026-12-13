package pt.alinha.organization.internal

import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Component
import org.springframework.transaction.event.TransactionalEventListener
import org.springframework.transaction.support.TransactionOperations
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.EvidenceCollected
import pt.alinha.pluginapi.EvidenceDescriber

private val log = LoggerFactory.getLogger(FailedCheckIntake::class.java)

/**
 * Reads each piece of provider evidence announced by [EvidenceCollected] (events only, ADR 0012; what it is about
 * through the provider's plugin-api [EvidenceDescriber], so there is no plugin-to-plugin dependency) and keeps
 * the Designated Officer's task for it up to date ([FailedCheckTasks]). A provider that is absent or fails is skipped,
 * and a failure here never reaches the provider's own transaction. Idempotent.
 */
@Component
class FailedCheckIntake(
    private val failedChecks: FailedCheckTasks,
    private val tenants: TenantContext,
    private val tx: TransactionOperations,
    private val describers: List<EvidenceDescriber>,
) {
    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: EvidenceCollected) {
        val describer = describers.firstOrNull { it.provider == event.provider } ?: return
        try {
            tenants.runAs(event) {
                val described = describer.describe(event.evidenceId) ?: return@runAs
                tx.executeWithoutResult { failedChecks.sync(event.provider, described) }
            }
        } catch (e: RuntimeException) {
            log.error("could not update the task of evidence {} of {}", event.evidenceId, event.provider, e)
        }
    }
}
