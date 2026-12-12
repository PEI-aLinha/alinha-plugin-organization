package pt.alinha.organization.internal

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantContextProvider
import pt.alinha.core.aigateway.AssistantContextSection
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.compliance.Applies
import pt.alinha.core.compliance.ApplicabilityResult
import pt.alinha.core.compliance.ApplicabilityRules
import pt.alinha.core.compliance.CompanySize
import pt.alinha.core.compliance.Nis2Classification
import pt.alinha.core.compliance.SizeData
import pt.alinha.organization.internal.domain.Sectors
import pt.alinha.organization.internal.persistence.OrganizationProfileEntity
import pt.alinha.organization.internal.persistence.OrganizationProfileRepository

/**
 * The organization's share of the assistant's context (ADR 0017): name, sector, size, NIS2 classification and the
 * frameworks that apply. Read-only and for the current tenant only (the repositories are tenant-filtered). Nothing
 * about people: no contacts, no NIF.
 */
@Component
class OrganizationAssistantContext(
    private val profiles: OrganizationProfileRepository,
    private val scope: ScopeService,
    private val rules: ApplicabilityRules,
) : AssistantContextProvider {
    override val id = "organization"
    override val label = "Organização"

    @Transactional(readOnly = true)
    override fun contextFor(caller: AssistantCaller): AssistantContextSection? {
        if (!caller.can(READ_RESOURCE, READ_ACTION)) return null
        val profile = profiles.findFirstBy() ?: return null
        // Defence in depth: the session's tenant must be the caller's.
        if (profile.tenantId != caller.tenant.value) return null
        val facts = profileFacts(profile) + scopeFacts(scope.current())
        return AssistantContextSection(facts.take(AssistantContextSection.MAX_FACTS))
    }

    private fun profileFacts(profile: OrganizationProfileEntity): List<AssistantFact> {
        val sector = Sectors.byId(profile.sector)
        val size = rules.companySize(SizeData(profile.employees, profile.turnover))
        return listOfNotNull(
            AssistantFact("Nome", profile.name),
            sector?.let { AssistantFact("Setor", it.label) },
            sector?.subsectors?.get(profile.subsector)?.let { AssistantFact("Subsetor", it) },
            AssistantFact("Dimensão", SIZE_LABELS.getValue(size)),
        )
    }

    private fun scopeFacts(result: ApplicabilityResult?): List<AssistantFact> {
        if (result == null) return emptyList()
        val official = result.officialNis2Classification
        val classification = NIS2_LABELS.getValue(result.effectiveNis2Classification)
        val origin = if (official != null) "oficial, do CNCS" else "indicativa"
        return listOfNotNull(
            AssistantFact("Classificação NIS2", "$classification ($origin)"),
            frameworksWhere(result, Applies.YES)?.let { AssistantFact("Enquadramentos aplicáveis", it) },
            frameworksWhere(result, Applies.REVIEW)?.let { AssistantFact("Enquadramentos a confirmar", it) },
        )
    }

    private fun frameworksWhere(result: ApplicabilityResult, applies: Applies): String? =
        result.frameworks.filter { it.applies == applies }
            .map { FRAMEWORK_LABELS[it.framework] ?: it.framework }
            .takeIf { it.isNotEmpty() }
            ?.joinToString(", ")

    internal companion object {
        /** The permission of `GET /api/organization/profile`. */
        const val READ_RESOURCE = "organization"
        const val READ_ACTION = "read"

        val SIZE_LABELS = mapOf(
            CompanySize.MICRO to "Microempresa",
            CompanySize.SMALL to "Pequena empresa",
            CompanySize.MEDIUM to "Média empresa",
            CompanySize.LARGE to "Grande empresa",
        )
        val NIS2_LABELS = mapOf(
            Nis2Classification.ESSENTIAL to "Essencial",
            Nis2Classification.IMPORTANT to "Importante",
            Nis2Classification.NOT_COVERED to "Não abrangida",
            Nis2Classification.TO_BE_ASSESSED to "Por avaliar",
        )
        val FRAMEWORK_LABELS = mapOf(
            "nis2-qnrcs" to "NIS2 / QNRCS",
            "gdpr" to "RGPD",
            "ai-act" to "Regulamento da IA",
        )
    }
}
