package pt.alinha.organization.internal

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantBriefingProvider
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.BriefingAction
import pt.alinha.core.aigateway.BriefingItem
import pt.alinha.core.aigateway.BriefingSection
import pt.alinha.core.aigateway.BriefingStatus
import pt.alinha.core.compliance.Applies
import pt.alinha.core.compliance.ApplicabilityResult
import pt.alinha.core.compliance.ApplicabilityRules
import pt.alinha.core.compliance.Nis2Classification
import pt.alinha.core.compliance.SizeData
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.internal.domain.Sectors
import pt.alinha.organization.internal.persistence.OrganizationProfileRepository

/**
 * The organization's part of the consultant's briefing (ADR 0024): sector, size, the NIS2 classification (the CNCS's when
 * registered, else the indicative one) and the frameworks that apply. As the profile and scope endpoints show it to who
 * reads the organization (`organization:read`). Never people, contacts, the NIF or the CNCS act's reference.
 */
@Component
class OrganizationBriefing(
    private val profiles: OrganizationProfileRepository,
    private val scope: ScopeService,
    private val rules: ApplicabilityRules,
    private val tenants: TenantContext,
) : AssistantBriefingProvider {
    override val id = "organization"
    override val order = 10

    @Transactional(readOnly = true)
    override fun briefingFor(caller: AssistantCaller): BriefingSection? {
        if (!caller.can(READ_RESOURCE, READ_ACTION)) return null
        if (runCatching { tenants.current() }.getOrNull() != caller.tenant) return null
        val profile = profiles.findFirstBy() ?: return null
        val sector = Sectors.byId(profile.sector)
        val size = rules.companySize(SizeData(profile.employees, profile.turnover))
        val result = scope.current()
        val profileItems = listOfNotNull(
            sector?.let { BriefingItem("Setor", it.label) },
            sector?.subsectors?.get(profile.subsector)?.let { BriefingItem("Subsetor", it) },
            BriefingItem("Dimensão", OrganizationAssistantContext.SIZE_LABELS.getValue(size)),
        )
        if (result == null) {
            return BriefingSection(
                id, TITLE, BriefingStatus.ATTENTION,
                profileItems + BriefingItem("Âmbito regulatório", "as perguntas de âmbito ainda não foram respondidas", SCOPE_ROUTE),
                listOf(
                    BriefingAction(
                        "Concluir o âmbito regulatório",
                        "Sem as respostas de âmbito não há classificação NIS2 nem enquadramentos.",
                        SCOPE_ROUTE, PRIORITY_SCOPE,
                    ),
                ),
            )
        }
        val toConfirm = frameworksWhere(result, Applies.REVIEW)
        val classification = result.effectiveNis2Classification
        val official = result.officialNis2Classification != null
        val items = profileItems + listOfNotNull(
            BriefingItem(
                "Classificação NIS2",
                "${OrganizationAssistantContext.NIS2_LABELS.getValue(classification)} (${if (official) "oficial, do CNCS" else "indicativa"})",
                SCOPE_ROUTE,
            ),
            frameworksWhere(result, Applies.YES)?.let { BriefingItem("Enquadramentos aplicáveis", it, SCOPE_ROUTE) },
            toConfirm?.let { BriefingItem("Enquadramentos a confirmar", it, SCOPE_ROUTE) },
        )
        val actions = listOfNotNull(
            BriefingAction(
                "Registar a classificação oficial do CNCS",
                "A classificação é indicativa e o CNCS pode qualificar a organização.",
                SCOPE_ROUTE, PRIORITY_QUALIFICATION,
            ).takeIf { !official && result.cncsMayQualify && classification != Nis2Classification.NOT_COVERED },
            BriefingAction(
                "Confirmar os enquadramentos pendentes",
                "Há enquadramentos a confirmar com o consultor: $toConfirm.",
                SCOPE_ROUTE, PRIORITY_CONFIRM,
            ).takeIf { toConfirm != null },
        )
        val status = if (classification == Nis2Classification.TO_BE_ASSESSED || toConfirm != null) BriefingStatus.ATTENTION else BriefingStatus.OK
        return BriefingSection(id, TITLE, status, items, actions)
    }

    private fun frameworksWhere(result: ApplicabilityResult, applies: Applies): String? =
        result.frameworks.filter { it.applies == applies }
            .map { OrganizationAssistantContext.FRAMEWORK_LABELS[it.framework] ?: it.framework }
            .takeIf { it.isNotEmpty() }
            ?.joinToString(", ")

    private companion object {
        const val READ_RESOURCE = "organization"
        const val READ_ACTION = "read"
        const val TITLE = "Organização e âmbito"
        const val SCOPE_ROUTE = "organization/scope"
        const val PRIORITY_SCOPE = 15
        const val PRIORITY_QUALIFICATION = 60
        const val PRIORITY_CONFIRM = 45
    }
}
