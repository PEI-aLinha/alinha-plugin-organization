package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantContextSection
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import java.util.UUID

private fun registration(nif: String, name: String) = """
    {"name": "$name", "nif": "$nif", "cae": "29320", "sector": "industria", "subsector": "automoveis",
     "services": "Fabrico de componentes para a indústria automóvel.", "employees": 120, "turnover": 18500000,
     "address": {"street": "Rua da Zona Industrial, 45", "postalCode": "3750-750", "city": "Águeda"},
     "contacts": {"phone": "234600120", "email": "geral@compagueda.pt"},
     "permanentContact": {"name": "Rui Santos", "phone": "912345678"}}
""".trimIndent()

private val SCOPE_ANSWERS = """
    {"publicBody": false,
     "nis2": {"entityTypes": ["MOTOR_VEHICLE_MANUFACTURING"], "criticalEntity": false,
              "significantImpact": false, "higherEducation": false},
     "gdpr": {"processesPersonalData": true, "regularOrRiskyProcessing": true},
     "aiAct": {"usesAiSystems": true, "providesAiSystems": false}}
""".trimIndent()

/** Grants only the given `resource:action` pairs. */
private class GrantedPermissions(private val granted: Set<String>) : Permissions {
    override fun has(resource: String, action: String) = "$resource:$action" in granted
}

@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class OrganizationAssistantContextTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) {
            OrganizationDatabase.register(registry)
            registry.add("alinha.provisioning.max-per-client-per-hour") { 1_000 }
        }
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var identity: FakeIdentityDirectory
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var provider: OrganizationAssistantContext

    @BeforeEach
    fun reset() {
        identity.assigned.clear()
        identity.failOnAssign = false
    }

    /** A NIF with a valid check digit that no other test uses (the NIF is unique across tenants). */
    private fun freshNif(): String {
        val base = (10_000_000 + (Math.random() * 89_999_999).toInt()).toString()
        val sum = base.mapIndexed { i, c -> c.digitToInt() * (9 - i) }.sum()
        val rest = sum % 11
        return base + (if (rest < 2) 0 else 11 - rest)
    }

    private fun registered(name: String, answered: Boolean = true, scopeAnswers: String = SCOPE_ANSWERS): TenantId {
        identity.assigned.clear()
        mvc.post("/api/organization/registration") {
            header("Authorization", "Bearer registrant.${UUID.randomUUID()}")
            contentType = MediaType.APPLICATION_JSON
            content = registration(freshNif(), name)
        }.andExpect { status { isCreated() } }
        val tenant = identity.assigned.single().second
        if (answered) {
            mvc.put("/api/organization/scope/answers") {
                header("Authorization", "Bearer responsible.${UUID.randomUUID()}.${tenant.value}")
                contentType = MediaType.APPLICATION_JSON
                content = scopeAnswers
            }.andExpect { status { isOk() } }
        }
        return tenant
    }

    private fun qualified(tenant: TenantId, classification: String) {
        mvc.put("/api/organization/scope/qualification") {
            header("Authorization", "Bearer responsible.${UUID.randomUUID()}.${tenant.value}")
            contentType = MediaType.APPLICATION_JSON
            content = """{"classification": "$classification", "actDate": "2026-01-15", "actReference": "CNCS/QA/2026/0042"}"""
        }.andExpect { status { isOk() } }
    }

    /** Asks as [tenant], outside a request, as the core would bind it. */
    private fun contextFor(tenant: TenantId, vararg granted: String): AssistantContextSection? {
        RequestContextHolder.resetRequestAttributes()
        return tenants.runAs(tenant) { provider.contextFor(AssistantCaller(tenant, GrantedPermissions(granted.toSet()))) }
    }

    @Test
    fun `gives the organization's profile and scope as facts`() {
        val tenant = registered("Componentes Águeda, Lda.")

        val section = contextFor(tenant, "organization:read")

        assertThat(provider.id).isEqualTo("organization")
        assertThat(provider.label).isEqualTo("Organização")
        assertThat(section!!.facts).contains(
            AssistantFact("Nome", "Componentes Águeda, Lda."),
            AssistantFact("Dimensão", "Média empresa"),
            AssistantFact("Classificação NIS2", "Importante (indicativa)"),
        )
        assertThat(section.facts.map { it.label }).contains("Setor", "Enquadramentos aplicáveis")
        assertThat(section.facts.size).isLessThanOrEqualTo(AssistantContextSection.MAX_FACTS)
    }

    @Test
    fun `never mentions people, contacts or the NIF`() {
        val tenant = registered("Componentes Águeda, Lda.")

        val values = contextFor(tenant, "organization:read")!!.facts.joinToString(" ") { "${it.label} ${it.value}" }

        assertThat(values).doesNotContain("Rui Santos", "912345678", "234600120", "geral@compagueda.pt", "NIF")
    }

    @Test
    fun `without scope answers gives only the profile`() {
        val tenant = registered("Sem Respostas, Lda.", answered = false)

        val labels = contextFor(tenant, "organization:read")!!.facts.map { it.label }

        assertThat(labels).contains("Nome", "Dimensão").doesNotContain("Classificação NIS2")
    }

    @Test
    fun `never shows another tenant's organization`() {
        val mine = registered("A Minha Empresa, Lda.")
        registered("Outra Empresa, S.A.")

        val values = contextFor(mine, "organization:read")!!.facts.map { it.value }

        assertThat(values).contains("A Minha Empresa, Lda.").doesNotContain("Outra Empresa, S.A.")
    }

    @Test
    fun `is null without the permission to read the organization`() {
        val tenant = registered("Componentes Águeda, Lda.")

        assertThat(contextFor(tenant, "organization-summary:read")).isNull()
    }

    @Test
    fun `is null before the organization is registered`() {
        assertThat(contextFor(TenantId(UUID.randomUUID()), "organization:read")).isNull()
    }

    @Test
    fun `is null when the session's tenant is not the caller's`() {
        val session = registered("Sessão, Lda.")
        val caller = TenantId(UUID.randomUUID())

        RequestContextHolder.resetRequestAttributes()
        val section = tenants.runAs(session) {
            provider.contextFor(AssistantCaller(caller, GrantedPermissions(setOf("organization:read"))))
        }

        assertThat(section).isNull()
    }

    @Test
    fun `lists the frameworks still to confirm apart from the applicable ones`() {
        // A public body: NIS2 is for the consultant to confirm with the CNCS (Applies.REVIEW).
        val tenant = registered("Câmara Exemplo", scopeAnswers = SCOPE_ANSWERS.replace("\"publicBody\": false", "\"publicBody\": true"))

        val facts = contextFor(tenant, "organization:read")!!.facts

        assertThat(facts).contains(
            AssistantFact("Enquadramentos a confirmar", "NIS2 / QNRCS"),
            AssistantFact("Classificação NIS2", "Por avaliar (indicativa)"),
        )
        assertThat(facts.single { it.label == "Enquadramentos aplicáveis" }.value).doesNotContain("NIS2")
    }

    @Test
    fun `gives the official CNCS classification over the indicative one`() {
        val tenant = registered("Componentes Águeda, Lda.")
        qualified(tenant, "essential")

        val facts = contextFor(tenant, "organization:read")!!.facts

        assertThat(facts).contains(AssistantFact("Classificação NIS2", "Essencial (oficial, do CNCS)"))
        assertThat(facts).doesNotContain(AssistantFact("Classificação NIS2", "Importante (indicativa)"))
    }
}
