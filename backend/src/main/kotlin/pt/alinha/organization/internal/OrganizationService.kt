package pt.alinha.organization.internal

import org.postgresql.util.PSQLException
import org.springframework.context.ApplicationEventPublisher
import org.springframework.dao.DataIntegrityViolationException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.audit.AuditTrail
import pt.alinha.core.tenant.CorrelationContext
import pt.alinha.core.tenant.TenantProvisioning
import pt.alinha.organization.api.AddressView
import pt.alinha.organization.api.ContactsView
import pt.alinha.organization.api.OrganizationApi
import pt.alinha.organization.api.OrganizationProfileView
import pt.alinha.organization.api.PermanentContactView
import pt.alinha.organization.events.OrganizationRegistered
import pt.alinha.organization.internal.domain.AddressInput
import pt.alinha.organization.internal.domain.ContactsInput
import pt.alinha.organization.internal.domain.FieldError
import pt.alinha.organization.internal.domain.PermanentContactInput
import pt.alinha.organization.internal.domain.OrganizationProfile
import pt.alinha.organization.internal.domain.OrganizationProfileInput
import pt.alinha.organization.internal.domain.OrganizationProfilePatch
import pt.alinha.organization.internal.domain.OrganizationProfileValidator
import pt.alinha.organization.internal.domain.Sectors
import pt.alinha.organization.internal.domain.Validation
import pt.alinha.organization.internal.persistence.OrganizationProfileEntity
import pt.alinha.organization.internal.persistence.OrganizationProfileRepository
import java.time.Instant
import java.util.UUID

internal const val ENTITY_TYPE = "organization"
internal const val NIF_CONSTRAINT = "organization_profile_nif_uq"

@Service
class OrganizationService(
    private val profiles: OrganizationProfileRepository,
    private val provisioning: TenantProvisioning,
    private val audit: AuditTrail,
    private val events: ApplicationEventPublisher,
    private val correlation: CorrelationContext,
    private val scope: ScopeService,
) : OrganizationApi {

    /**
     * Creates the caller's organization and tenant (organization#2, ADR 0004). Not @Transactional: the core opens
     * the transaction. Who registered it is the actor of the `organization.registered` audit entry.
     */
    fun register(input: OrganizationProfileInput): OrganizationProfileView {
        val profile = validated(input)
        return provisioning.provisionForCurrentUser { tenantId ->
            val now = Instant.now()
            val entity = save(OrganizationProfileEntity(UUID.randomUUID(), now, profile))
            audit.record(
                "organization.registered", ENTITY_TYPE, entity.id.toString(),
                mapOf("sector" to profile.sector, "subsector" to profile.subsector),
            )
            events.publishEvent(OrganizationRegistered(tenantId, correlation.current(), entity.id, now))
            entity.toView()
        }
    }

    @Transactional(readOnly = true)
    override fun currentProfile(): OrganizationProfileView? = profiles.findFirstBy()?.toView()

    /**
     * Replaces the current tenant's organization data with [input]: an optional field left out is cleared. [version]
     * must match, so a stale form cannot overwrite changes. The NIF cannot change.
     */
    @Transactional
    fun update(input: OrganizationProfileInput, version: Long?): OrganizationProfileView {
        // Looked up first: with no organization there is nothing to correct, whatever the data.
        val entity = profiles.findFirstBy() ?: throw OrganizationNotRegisteredException()
        val missingVersion = if (version == null) {
            listOf(FieldError("version", "Recarregue a página e volte a fazer as alterações."))
        } else {
            emptyList()
        }
        val profile = validated(input, missingVersion)
        if (version != entity.version) throw StaleVersionException()
        return apply(entity, profile)
    }

    /**
     * Changes only the descriptive fields [patch] carries and keeps everything else (organization#2, assistant). The
     * current version is read here, so the caller needs none: for a flat, one-shot operation (the assistant's card)
     * rather than a form that may be stale. The NIF, contacts, address and domain are never touched.
     */
    @Transactional
    fun patch(patch: OrganizationProfilePatch): OrganizationProfileView {
        val entity = profiles.findFirstBy() ?: throw OrganizationNotRegisteredException()
        if (patch.isEmpty()) {
            throw InvalidOrganizationException(listOf(FieldError("body", "Indique pelo menos um campo a alterar.")))
        }
        val current = entity.toProfile()
        val sectorChanged = patch.sector != null && patch.sector != current.sector
        val input = OrganizationProfileInput(
            name = current.name,
            nif = current.nif,
            cae = patch.cae ?: current.cae,
            sector = patch.sector ?: current.sector,
            // A subsector belongs to one sector: a new sector without one of its own leaves none.
            subsector = patch.subsector ?: if (sectorChanged) null else current.subsector,
            services = patch.services ?: current.services,
            employees = patch.employees ?: current.employees.toLong(),
            turnover = patch.turnover ?: current.turnover,
            address = AddressInput(current.address.street, current.address.postalCode, current.address.city),
            contacts = ContactsInput(current.contacts.phone, current.contacts.email),
            permanentContact = PermanentContactInput(current.permanentContact.name, current.permanentContact.phone),
            domain = current.domain,
        )
        return apply(entity, validated(input))
    }

    private fun apply(entity: OrganizationProfileEntity, profile: OrganizationProfile): OrganizationProfileView {
        // The NIF identifies the company: it is fixed at registration (product decision, organization#2).
        if (profile.nif != entity.nif) {
            throw InvalidOrganizationException(listOf(FieldError("nif", "O NIF não pode ser alterado depois do registo.")))
        }
        val employeesBefore = entity.employees
        val turnoverBefore = entity.turnover
        val changed = entity.update(profile, Instant.now())
        if (changed.isEmpty()) return entity.toView()
        val saved = save(entity)
        audit.record("organization.updated", ENTITY_TYPE, saved.id.toString(), mapOf("changed" to changed))
        // The size decides the indicative NIS2 classification: say so when it changes it.
        scope.recordSizeChange(employeesBefore, turnoverBefore, saved)
        return saved.toView()
    }

    private fun validated(input: OrganizationProfileInput, extraErrors: List<FieldError> = emptyList()): OrganizationProfile =
        when (val result = OrganizationProfileValidator.validate(input, extraErrors)) {
            is Validation.Valid -> result.profile
            is Validation.Invalid -> throw InvalidOrganizationException(result.errors)
        }

    private fun save(entity: OrganizationProfileEntity): OrganizationProfileEntity =
        try {
            profiles.saveAndFlush(entity)
        } catch (e: DataIntegrityViolationException) {
            if (violatedConstraint(e) == NIF_CONSTRAINT) throw NifAlreadyRegisteredException()
            throw e
        }
}

/**
 * The constraint PostgreSQL names in its error fields. Not parsed from the message, whose wording depends on the
 * server's `lc_messages` (and so does Hibernate's own extraction).
 */
internal fun violatedConstraint(e: Throwable): String? =
    generateSequence(e) { it.cause }.take(MAX_CAUSE_DEPTH)
        .filterIsInstance<PSQLException>().firstOrNull()?.serverErrorMessage?.constraint

private const val MAX_CAUSE_DEPTH = 20

internal fun OrganizationProfileEntity.toView() = OrganizationProfileView(
    id = id,
    version = version,
    name = name,
    nif = nif,
    cae = cae,
    sector = sector,
    subsector = subsector,
    sectorAnnex = Sectors.byId(sector)?.annex?.name,
    services = services,
    employees = employees,
    turnover = turnover,
    address = AddressView(street, postalCode, city),
    contacts = ContactsView(phone, email),
    permanentContact = PermanentContactView(permanentContactName, permanentContactPhone),
    domain = domain,
    registeredAt = registeredAt,
    updatedAt = updatedAt,
)
