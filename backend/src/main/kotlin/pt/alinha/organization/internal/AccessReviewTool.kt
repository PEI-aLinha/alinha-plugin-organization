package pt.alinha.organization.internal

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.AssistantToolSpec
import pt.alinha.core.tenant.TenantContext
import java.time.ZoneId

private val ACCESS_REVIEW_READ = AssistantPermissionSpec("member", "read")
private val LISBON_ZONE = ZoneId.of("Europe/Lisbon")

private fun pessoas(n: Int) = if (n == 1) "1 pessoa" else "$n pessoas"

/**
 * What the access review says, as facts for the assistant: when it was last confirmed and how many people it covered,
 * when the next is due, and whether it is late. Never names or e-mails (RNF15): the count is all the review keeps.
 */
internal fun accessReviewFacts(view: AccessReviewView): List<AssistantFact> {
    val last = view.lastReviewedAt
    if (last == null || view.members == null) {
        return listOf(AssistantFact("Última revisão de acessos", "nunca"), AssistantFact("Revisão de acessos", "por fazer"))
    }
    val lastDay = last.atZone(LISBON_ZONE).toLocalDate()
    val lastFact = AssistantFact("Última revisão de acessos", "$lastDay, com ${pessoas(view.members)}")
    val next = view.nextDueOn
    return if (view.due) {
        listOf(lastFact, AssistantFact("Revisão de acessos", "em atraso, devia ter sido feita até $next"))
    } else {
        listOf(lastFact, AssistantFact("Próxima revisão de acessos", next.toString()), AssistantFact("Revisão de acessos", "em dia"))
    }
}

/** The periodic access review (ADR 0023): for whoever may read the team (`member:read`, the Designated Officer). */
@Component
class GetAccessReviewStatusTool(private val reviews: AccessReviewService, private val tenants: TenantContext) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "get_access_review_status",
        label = "Revisão de acessos",
        description = "Whether the organization's periodic review of who has access is up to date: when it was last " +
            "confirmed, how many people it covered and when the next is due. No names. For who manages the team.",
        permission = ACCESS_REVIEW_READ,
        params = emptyList(),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(ACCESS_REVIEW_READ.resource, ACCESS_REVIEW_READ.action) || !isCurrentTenant(tenants, caller)) return null
        return AssistantToolResult(accessReviewFacts(reviews.latest()), emptyList())
    }
}
