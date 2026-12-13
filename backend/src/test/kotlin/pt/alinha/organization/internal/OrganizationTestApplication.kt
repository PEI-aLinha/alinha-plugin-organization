package pt.alinha.organization.internal

import io.micrometer.core.instrument.MeterRegistry
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import org.springframework.boot.SpringBootConfiguration
import org.springframework.boot.autoconfigure.EnableAutoConfiguration
import org.springframework.boot.persistence.autoconfigure.EntityScan
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.annotation.Primary
import org.springframework.context.event.EventListener
import org.springframework.core.task.TaskDecorator
import org.springframework.data.jpa.repository.config.EnableJpaRepositories
import org.springframework.security.oauth2.jwt.Jwt
import org.springframework.security.oauth2.jwt.JwtDecoder
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import org.testcontainers.postgresql.PostgreSQLContainer
import pt.alinha.core.access.internal.AccessWebConfig
import pt.alinha.core.access.internal.RequiresPermissionInterceptor
import pt.alinha.core.access.internal.RolePermissionRegistry
import pt.alinha.core.access.internal.SecurityConfig
import pt.alinha.core.audit.internal.AuditActor
import pt.alinha.core.audit.internal.JpaAuditTrail
import pt.alinha.core.compliance.ApplicabilityRules
import pt.alinha.core.registry.PluginRegistry
import pt.alinha.core.tenant.internal.CorrelationIdFilter
import pt.alinha.core.tenant.internal.HibernateTenantResolver
import pt.alinha.core.tenant.internal.AsyncListenersConfig
import pt.alinha.core.tenant.internal.DirectoryMember
import pt.alinha.core.tenant.internal.IdentityDirectory
import pt.alinha.core.tenant.internal.IdentityMembership
import pt.alinha.core.tenant.internal.TenantMembershipService
import pt.alinha.core.tenant.internal.JwtTenantContext
import pt.alinha.core.tenant.internal.RegistrationRateLimiter
import pt.alinha.core.tenant.internal.ScopedCorrelationContext
import pt.alinha.core.tenant.internal.TenantProvisioner
import pt.alinha.core.tenant.internal.TenantResolutionInterceptor
import pt.alinha.core.tenant.internal.TenantWebConfig
import pt.alinha.core.tenant.AssignedConsultant
import pt.alinha.core.tenant.ConsultantAssignment
import pt.alinha.core.tenant.ConsultantContact
import pt.alinha.core.tenant.ConsultantContacts
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.OrganizationPlugin
import pt.alinha.organization.api.AnalystInvitation
import pt.alinha.organization.api.InvitationMailer
import pt.alinha.organization.events.ConsultantAssigned
import pt.alinha.organization.internal.persistence.OrganizationProfileRepository
import pt.alinha.organization.internal.web.ConsultantsController
import pt.alinha.organization.internal.web.AccessReviewController
import pt.alinha.organization.internal.web.MembersController
import pt.alinha.organization.internal.web.OrganizationController
import pt.alinha.organization.internal.web.OrganizationProblems
import pt.alinha.organization.internal.web.ScopeController
import pt.alinha.organization.internal.web.TaskController
import pt.alinha.pluginapi.TenantId
import org.springframework.http.HttpStatus
import org.springframework.web.ErrorResponseException
import pt.alinha.core.identity.DisplayName
import pt.alinha.core.identity.DisplayNameKind
import pt.alinha.core.identity.UserDirectory
import java.util.Collections
import java.util.concurrent.atomic.AtomicInteger

/** Keeps memberships in memory instead of calling Keycloak (ADR 0007). */
class FakeIdentityMembership : IdentityMembership {
    val accounts: MutableMap<String, DirectoryMember> = Collections.synchronizedMap(mutableMapOf())
    private val tenantOf: MutableMap<String, TenantId> = Collections.synchronizedMap(mutableMapOf())

    fun add(subject: String, tenant: TenantId, role: String) {
        accounts[subject] = DirectoryMember(subject, "$subject@empresa.pt", "Pessoa ${subject.take(4)}", setOf(role))
        tenantOf[subject] = tenant
    }

    override fun joinTenant(subject: String, tenantId: TenantId, role: String) = add(subject, tenantId, role)

    override fun leaveTenant(subject: String, tenantId: TenantId, role: String) {
        if (tenantOf[subject] == tenantId) {
            tenantOf.remove(subject)
            accounts.remove(subject)
        }
    }

    override fun members(tenantId: TenantId) = accounts.values.filter { tenantOf[it.subject] == tenantId }

    override fun endSessions(subject: String) = Unit
}

/**
 * Names whoever [names] knows and anyone else as removed, as the core's directory answers for a deleted account or one
 * unrelated to the current organization. [failWith] makes it throw, like the identity provider (503) or with any other
 * error. One instance serves every test class in the context: tests that change it call [reset] afterwards.
 */
class FakeUserDirectory : UserDirectory {
    val names: MutableMap<String, String> = Collections.synchronizedMap(mutableMapOf())
    @Volatile var failWith: RuntimeException? = null

    override fun names(subjects: Collection<String>): Map<String, DisplayName> {
        failWith?.let { throw it }
        return subjects.associateWith { subject ->
            names[subject]?.let { DisplayName(it, DisplayNameKind.PERSON) } ?: DisplayName("Utilizador removido", DisplayNameKind.REMOVED)
        }
    }

    fun reset() {
        names.clear()
        failWith = null
    }
}

/** Records the invitations it is asked to send; [failWith] makes it throw, like a mail queue that is down. */
class FakeInvitationMailer : InvitationMailer {
    val sent: MutableList<AnalystInvitation> = Collections.synchronizedList(mutableListOf())
    @Volatile var failWith: RuntimeException? = null

    override fun send(invitation: AnalystInvitation) {
        failWith?.let { throw it }
        sent += invitation
    }
}

/** Records assignments instead of calling Keycloak; can be told to fail. */
class FakeIdentityDirectory : IdentityDirectory {
    val assigned: MutableList<Pair<String, TenantId>> = Collections.synchronizedList(mutableListOf())
    @Volatile var failOnAssign = false

    override fun assignTenant(subject: String, tenantId: TenantId) {
        if (failOnAssign) error("identity provider down")
        assigned += subject to tenantId
    }

    override fun revokeTenant(subject: String, tenantId: TenantId) = Unit
}

/**
 * Each organization's consultants as the identity provider would list them, answered for the current organization
 * only (as the core reads its group); settable per test, and can be told to fail like the identity provider.
 */
class FakeConsultantContacts(private val tenants: TenantContext) : ConsultantContacts {
    val listed: MutableMap<TenantId, List<ConsultantContact>> = Collections.synchronizedMap(mutableMapOf())
    @Volatile var fail = false

    override fun consultantEmails() = consultants().mapNotNull { c -> c.email?.let { c.subject to it } }.toMap()

    override fun consultants(): List<ConsultantContact> {
        if (fail) throw ErrorResponseException(HttpStatus.SERVICE_UNAVAILABLE)
        return listed[tenants.current()].orEmpty()
    }
}

/**
 * Stands in for the core's assignment (tested in the core): records each call's tenant and how its transaction ended
 * (TransactionSynchronization.STATUS_*); the answer can be set.
 */
class FakeConsultantAssignment(private val tenants: TenantContext) : ConsultantAssignment {
    val calls: MutableList<Call> = Collections.synchronizedList(mutableListOf())
    val transactionOutcomes: MutableList<Int> = Collections.synchronizedList(mutableListOf())
    @Volatile var answer: () -> AssignedConsultant? = { AssignedConsultant("consultant-sub", newlyAssigned = true) }

    data class Call(val tenant: TenantId, val inTransaction: Boolean)

    override fun assignConsultant(): AssignedConsultant? {
        val inTransaction = TransactionSynchronizationManager.isActualTransactionActive()
        FinishedAsyncTasks.assignmentOnThisThread.set(true)
        calls += Call(tenants.current(), inTransaction)
        if (inTransaction) {
            TransactionSynchronizationManager.registerSynchronization(object : TransactionSynchronization {
                override fun afterCompletion(status: Int) {
                    transactionOutcomes += status
                }
            })
        }
        return answer()
    }
}

/**
 * Counts finished @Async tasks that asked for a consultant, i.e. runs of the assignment listener, publish step
 * included (Boot applies a TaskDecorator bean to the executor @EnableAsync uses). A test waits for them instead of
 * sleeping before it asserts that nothing was published; other async tasks are not counted.
 */
class FinishedAsyncTasks : TaskDecorator {
    companion object {
        /** Set by [FakeConsultantAssignment] on the thread that runs the listener. */
        val assignmentOnThisThread: ThreadLocal<Boolean> = ThreadLocal.withInitial { false }
    }

    private val finished = AtomicInteger()

    fun count(): Int = finished.get()

    override fun decorate(runnable: Runnable) = Runnable {
        try {
            runnable.run()
        } finally {
            if (assignmentOnThisThread.get()) finished.incrementAndGet()
            assignmentOnThisThread.remove()
        }
    }
}

/** Collects [ConsultantAssigned], which is published on the listener's thread (ApplicationEvents only sees the test's). */
class ConsultantAssignedCollector {
    val events: MutableList<ConsultantAssigned> = Collections.synchronizedList(mutableListOf())

    @EventListener
    fun on(event: ConsultantAssigned) {
        events += event
    }
}

/**
 * The plugin with the core's real RBAC, tenant resolution, provisioning and audit trail on PostgreSQL. Only the JWT
 * decoder and the identity provider are fakes. Token value: `<role>.<sub>[.<tenant>]` (a colon is not allowed in a Bearer token); a consultant's tenant is
 * its assigned organization, a client user's is `tenant_id`.
 */
@SpringBootConfiguration
@EnableAutoConfiguration
@EntityScan(basePackages = ["pt.alinha.organization", "pt.alinha.core.audit"])
@EnableJpaRepositories(basePackageClasses = [OrganizationProfileRepository::class])
@Import(
    SecurityConfig::class, AccessWebConfig::class, RequiresPermissionInterceptor::class,
    RolePermissionRegistry::class, PluginRegistry::class,
    TenantWebConfig::class, TenantResolutionInterceptor::class, JwtTenantContext::class,
    HibernateTenantResolver::class, CorrelationIdFilter::class, ScopedCorrelationContext::class, TenantProvisioner::class, RegistrationRateLimiter::class, AuditActor::class, JpaAuditTrail::class,
    OrganizationPlugin::class, OrganizationService::class, OrganizationController::class, OrganizationProblems::class,
    ApplicabilityRules::class, ScopeService::class, ScopeController::class, OrganizationAssistantContext::class,
    TaskService::class, TaskController::class, GetRegulatoryScopeTool::class, ListMyTasksTool::class, OrganizationBriefing::class,
    GetTaskTool::class, ListTeamTasksTool::class, TaskAssistantActions::class, OrganizationChatActions::class,
    ListMembersTool::class, ListInvitationsTool::class,
    AsyncListenersConfig::class, ConsultantAssignmentListener::class,
    TenantMembershipService::class, MembersService::class, MembersController::class, AccessReviewService::class, AccessReviewController::class,
    ConsultantsService::class, ConsultantsController::class, OrganizationProfileDescriberImpl::class,
)
class OrganizationTestApplication {
    @Bean
    fun identityDirectory() = FakeIdentityDirectory()

    @Bean
    fun userDirectory() = FakeUserDirectory()

    @Bean
    fun invitationMailer() = FakeInvitationMailer()

    @Bean
    fun consultantAssignment(tenants: TenantContext) = FakeConsultantAssignment(tenants)

    @Bean
    fun consultantContacts(tenants: TenantContext) = FakeConsultantContacts(tenants)

    @Bean
    fun consultantAssignedEvents() = ConsultantAssignedCollector()

    @Bean
    fun finishedAsyncTasks() = FinishedAsyncTasks()

    @Bean
    fun identityMembership() = FakeIdentityMembership()

    /** The provisioner requires one (its orphan metric must be exported); the app gets it from Actuator. */
    @Bean
    fun meterRegistry(): MeterRegistry = SimpleMeterRegistry()

    @Bean
    @Primary
    fun testJwtDecoder(): JwtDecoder = JwtDecoder { token ->
        val (role, sub, tenant) = (token.split(".") + listOf("", "")).take(3)
        val builder = Jwt.withTokenValue(token).header("alg", "none").subject(sub).claim("email_verified", true)
            // A Bearer token cannot hold an `@`: every test account's email is derived from its `sub`.
            .claim("email", "$sub@empresa.pt")
            .claim("realm_access", mapOf("roles" to listOf(role)))
        when {
            tenant.isEmpty() -> Unit
            role == "consultant" -> builder.claim("tenants", listOf(tenant))
            else -> builder.claim("tenant_id", tenant)
        }
        builder.build()
    }
}

private const val MAX_POOL_SIZE = 5

object OrganizationDatabase {
    val postgres: PostgreSQLContainer = PostgreSQLContainer("postgres:17").apply { start() }

    fun register(registry: DynamicPropertyRegistry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl)
        registry.add("spring.datasource.username", postgres::getUsername)
        registry.add("spring.datasource.password", postgres::getPassword)
        // Each test class with its own @DynamicPropertySource gets a context of its own, and Hikari's default of 10
        // connections each would use up PostgreSQL's max_connections of 100 as the classes grow.
        registry.add("spring.datasource.hikari.maximum-pool-size") { MAX_POOL_SIZE }
        registry.add("spring.jpa.hibernate.ddl-auto") { "validate" }
        // As in the application: a session opened before the tenant is known would keep "no tenant".
        registry.add("spring.jpa.open-in-view") { "false" }
        registry.add("spring.flyway.locations") { "classpath:db/migration" }
        registry.add("spring.security.oauth2.resourceserver.jwt.issuer-uri") { "https://keycloak.test/realms/alinha" }
        registry.add("spring.security.oauth2.resourceserver.jwt.audiences") { "alinha-api" }
    }
}
