package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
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
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantBriefingProvider
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.BriefingSection
import pt.alinha.core.aigateway.BriefingStatus
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.internal.AssistantToolRegistry
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.api.TaskApi
import pt.alinha.organization.api.TaskAssignment
import pt.alinha.pluginapi.TenantId
import java.time.LocalDate
import java.util.UUID

private const val QUESTION = "assessment-question"
private const val LABEL = "Pergunta da avaliação"

/** The assistant's read tools of the organization plugin (ADR 0023): the endpoints' permission and visibility, no people. */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class OrganizationAssistantToolsTest {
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
    @Autowired private lateinit var tools: List<AssistantTool>
    @Autowired private lateinit var briefingProviders: List<AssistantBriefingProvider>
    @Autowired private lateinit var taskApi: TaskApi
    @Autowired private lateinit var tx: TransactionTemplate

    private fun freshNif(): String {
        val base = (10_000_000 + (Math.random() * 89_999_999).toInt()).toString()
        val sum = base.mapIndexed { i, c -> c.digitToInt() * (9 - i) }.sum()
        val rest = sum % 11
        return base + (if (rest < 2) 0 else 11 - rest)
    }

    private fun registered(name: String, answered: Boolean = true): TenantId {
        identity.assigned.clear()
        mvc.post("/api/organization/registration") {
            header("Authorization", "Bearer registrant.${UUID.randomUUID()}")
            contentType = MediaType.APPLICATION_JSON
            content = """{"name": "$name", "nif": "${freshNif()}", "cae": "29320", "sector": "industria",
                "subsector": "automoveis", "services": "Fabrico de componentes.", "employees": 120, "turnover": 18500000,
                "address": {"street": "Rua da Zona Industrial, 45", "postalCode": "3750-750", "city": "Águeda"},
                "contacts": {"phone": "234600120", "email": "geral@compagueda.pt"},
                "permanentContact": {"name": "Rui Santos", "phone": "912345678"}}"""
        }.andExpect { status { isCreated() } }
        val tenant = identity.assigned.single().second
        if (answered) {
            mvc.put("/api/organization/scope/answers") {
                header("Authorization", "Bearer responsible.${UUID.randomUUID()}.${tenant.value}")
                contentType = MediaType.APPLICATION_JSON
                content = """{"publicBody": false,
                    "nis2": {"entityTypes": ["MOTOR_VEHICLE_MANUFACTURING"], "criticalEntity": false,
                             "significantImpact": false, "higherEducation": false},
                    "gdpr": {"processesPersonalData": true, "regularOrRiskyProcessing": true},
                    "aiAct": {"usesAiSystems": true, "providesAiSystems": false}}"""
            }.andExpect { status { isOk() } }
        }
        return tenant
    }

    private fun caller(tenant: TenantId, subject: String?, vararg granted: String) =
        AssistantCaller(
            tenant,
            object : Permissions {
                override fun has(resource: String, action: String) = "$resource:$action" in granted
            },
            subject,
        )

    /** Asks as the core would: in the request of [requestTenant], for a caller of [tenant]. */
    private fun call(
        name: String,
        tenant: TenantId,
        args: Map<String, Any?> = emptyMap(),
        subject: String? = null,
        requestTenant: TenantId = tenant,
        vararg granted: String,
    ): List<AssistantFact>? {
        RequestContextHolder.resetRequestAttributes()
        return tenants.runAs(requestTenant) {
            tx.execute { tools.single { it.spec.name == name }.call(caller(tenant, subject, *granted), args)?.facts }
        }
    }

    private fun assign(tenant: TenantId, reference: String, assignee: String, due: LocalDate? = null, title: String = "Responder à pergunta $reference") {
        RequestContextHolder.resetRequestAttributes()
        tenants.runAs(tenant) {
            tx.execute { taskApi.assign(TaskAssignment(QUESTION, LABEL, reference, title, assignee, due, null)) }
        }
    }

    private fun List<AssistantFact>?.text() = orEmpty().joinToString("\n") { "${it.label}: ${it.value}" }

    @Test
    fun `the core accepts the tools and offers each only with its permission`() {
        val tenant = TenantId(UUID.randomUUID())
        val registry = AssistantToolRegistry(tools)
        fun offered(vararg granted: String) = registry.offered(caller(tenant, "sub", *granted)).map { it.spec.name }

        assertThat(offered("organization:read", "task:read")).containsExactly("get_regulatory_scope", "get_task", "list_my_tasks")
        assertThat(offered("organization:read")).containsExactly("get_regulatory_scope")
        assertThat(offered("task:read")).containsExactly("get_task", "list_my_tasks")
        assertThat(offered("member:read", "task:manage")).containsExactly("list_team_tasks")
        assertThat(offered("member:read")).isEmpty()
    }

    @Test
    fun `get_regulatory_scope gives the classification, size, sector, entity types and what applies, each as the endpoint shows`() {
        val tenant = registered("Componentes Águeda, Lda.")

        val facts = call("get_regulatory_scope", tenant, granted = arrayOf("organization:read"))!!

        val byLabel = facts.associate { it.label to it.value }
        assertThat(byLabel["Classificação NIS2"]).isEqualTo("Importante (indicativa)")
        assertThat(byLabel["Dimensão"]).isEqualTo("Média empresa")
        assertThat(byLabel["Setor"]).isNotBlank()
        assertThat(byLabel["Tipos de entidade NIS2"]).isNotBlank()
        assertThat(byLabel["NIS2 / QNRCS"]).startsWith("aplica-se")
        assertThat(byLabel["RGPD"]).startsWith("aplica-se")
        assertThat(facts.size).isLessThanOrEqualTo(30)
    }

    @Test
    fun `get_regulatory_scope gives the official classification over the indicative one`() {
        val tenant = registered("Componentes Águeda, Lda.")
        mvc.put("/api/organization/scope/qualification") {
            header("Authorization", "Bearer responsible.${UUID.randomUUID()}.${tenant.value}")
            contentType = MediaType.APPLICATION_JSON
            content = """{"classification": "essential", "actDate": "2026-01-15", "actReference": "CNCS/QA/2026/0042"}"""
        }.andExpect { status { isOk() } }

        val text = call("get_regulatory_scope", tenant, granted = arrayOf("organization:read")).text()

        assertThat(text).contains("Classificação NIS2: Essencial (oficial, do CNCS)")
        assertThat(text).doesNotContain("CNCS/QA/2026/0042")
    }

    @Test
    fun `get_regulatory_scope says so when the questions have not been answered yet`() {
        val tenant = registered("Sem Respostas, Lda.", answered = false)

        val facts = call("get_regulatory_scope", tenant, granted = arrayOf("organization:read"))!!

        assertThat(facts.map { it.label }).contains("Dimensão", "Âmbito").doesNotContain("Classificação NIS2")
    }

    @Test
    fun `get_regulatory_scope never shows people, contacts or the NIF`() {
        val tenant = registered("Componentes Águeda, Lda.")

        val text = call("get_regulatory_scope", tenant, granted = arrayOf("organization:read")).text()

        assertThat(text).doesNotContain("Rui Santos", "912345678", "234600120", "geral@compagueda.pt", "NIF")
    }

    @Test
    fun `get_regulatory_scope is null without permission, for another organization and before registration`() {
        val mine = registered("A Minha Empresa, Lda.")
        val other = registered("Outra Empresa, S.A.")

        assertThat(call("get_regulatory_scope", mine, granted = arrayOf("task:read"))).isNull()
        assertThat(call("get_regulatory_scope", mine, requestTenant = other, granted = arrayOf("organization:read"))).isNull()
        assertThat(call("get_regulatory_scope", TenantId(UUID.randomUUID()), granted = arrayOf("organization:read"))).isNull()
        assertThat(call("get_regulatory_scope", mine, granted = arrayOf("organization:read")).text())
            .contains("Importante").doesNotContain("Outra Empresa")
    }

    @Test
    fun `list_my_tasks gives only the caller's own tasks, open ones first by due date, with the total`() {
        val tenant = TenantId(UUID.randomUUID())
        val ana = "ana-${UUID.randomUUID()}"
        val bruno = "bruno-${UUID.randomUUID()}"
        assign(tenant, "q1", ana, LocalDate.of(2999, 12, 10))
        assign(tenant, "q2", ana, LocalDate.of(2999, 12, 5), title = "Responder sobre o controlo X")
        assign(tenant, "q3", ana)
        assign(tenant, "q4", bruno)
        assign(TenantId(UUID.randomUUID()), "q5", ana)

        val facts = call("list_my_tasks", tenant, subject = ana, granted = arrayOf("task:read"))!!

        assertThat(facts.first()).isEqualTo(AssistantFact("Tarefas encontradas", "3"))
        assertThat(facts.drop(1).map { it.label })
            .containsExactly("Responder sobre o controlo X", "Responder à pergunta q1", "Responder à pergunta q3")
        assertThat(facts[1].value).startsWith("tipo: $LABEL; estado: aberta; prazo: 2999-12-05; id=")
        assertThat(facts[3].value).startsWith("tipo: $LABEL; estado: aberta; sem prazo; id=")
        assertThat(facts.text()).doesNotContain(bruno, ana)
    }

    @Test
    fun `list_my_tasks filters by status, marks overdue ones and keeps to the limit`() {
        val tenant = TenantId(UUID.randomUUID())
        val ana = "ana-${UUID.randomUUID()}"
        assign(tenant, "q1", ana, LocalDate.of(2020, 1, 1))
        assign(tenant, "q2", ana)
        assign(tenant, "q3", ana)
        RequestContextHolder.resetRequestAttributes()
        tenants.runAs(tenant) { tx.execute { taskApi.complete(QUESTION, "q3") } }

        fun labels(args: Map<String, Any?>) = call("list_my_tasks", tenant, args, ana, granted = arrayOf("task:read"))!!.drop(1)

        assertThat(labels(mapOf("status" to "done")).map { it.label }).containsExactly("Responder à pergunta q3")
        assertThat(labels(mapOf("status" to "open")).map { it.label }).containsExactly("Responder à pergunta q1", "Responder à pergunta q2")
        assertThat(labels(mapOf("status" to "open")).first().value).contains("em atraso")
        assertThat(labels(mapOf("limit" to 1))).hasSize(1)
        assertThat(call("list_my_tasks", tenant, mapOf("limit" to 1), ana, granted = arrayOf("task:read"))!!.first().value).isEqualTo("3")
    }

    @Test
    fun `list_my_tasks is null without the permission, without a signed-in person, for another organization or with no tasks`() {
        val tenant = TenantId(UUID.randomUUID())
        val ana = "ana-${UUID.randomUUID()}"
        assign(tenant, "q1", ana)
        val other = TenantId(UUID.randomUUID())

        assertThat(call("list_my_tasks", tenant, subject = ana, granted = arrayOf("task:manage"))).isNull()
        assertThat(call("list_my_tasks", tenant, subject = null, granted = arrayOf("task:read"))).isNull()
        assertThat(call("list_my_tasks", tenant, subject = ana, requestTenant = other, granted = arrayOf("task:read"))).isNull()
        assertThat(call("list_my_tasks", other, subject = ana, granted = arrayOf("task:read"))).isNull()
    }

    // -- the consultant's briefing (ADR 0024) -------------------------------------------------------------------

    private fun briefing(
        tenant: TenantId,
        requestTenant: TenantId = tenant,
        vararg granted: String = arrayOf("organization:read"),
    ): BriefingSection? {
        RequestContextHolder.resetRequestAttributes()
        val caller = AssistantCaller(tenant, object : Permissions {
            override fun has(resource: String, action: String) = "$resource:$action" in granted
        })
        return tenants.runAs(requestTenant) { tx.execute { briefingProviders.single { it.id == "organization" }.briefingFor(caller) } }
    }

    private fun BriefingSection.text() = items.joinToString("\n") { "${it.label}: ${it.value}" }

    @Test
    fun `the briefing gives the sector, size, NIS2 classification and what applies, with the scope page as the route`() {
        val tenant = registered("Componentes Águeda, Lda.")

        val section = briefing(tenant)!!

        assertThat(section.status).isEqualTo(BriefingStatus.OK)
        assertThat(section.items.associate { it.label to it.value }).containsEntry("Dimensão", "Média empresa")
            .containsEntry("Classificação NIS2", "Importante (indicativa)")
        assertThat(section.text()).contains("Setor:", "Enquadramentos aplicáveis:", "NIS2 / QNRCS")
        assertThat(section.items.single { it.label == "Classificação NIS2" }.route).isEqualTo("organization/scope")
    }

    @Test
    fun `the briefing gives the official classification of the CNCS over the indicative one`() {
        val tenant = registered("Componentes Águeda, Lda.")
        mvc.put("/api/organization/scope/qualification") {
            header("Authorization", "Bearer responsible.${UUID.randomUUID()}.${tenant.value}")
            contentType = MediaType.APPLICATION_JSON
            content = """{"classification": "essential", "actDate": "2026-01-15", "actReference": "CNCS/QA/2026/0042"}"""
        }.andExpect { status { isOk() } }

        val section = briefing(tenant)!!

        assertThat(section.text()).contains("Classificação NIS2: Essencial (oficial, do CNCS)").doesNotContain("CNCS/QA/2026/0042")
        assertThat(section.nextActions.map { it.label }).doesNotContain("Registar a classificação oficial do CNCS")
    }

    @Test
    fun `the briefing without the scope answers asks to conclude them`() {
        val tenant = registered("Sem Respostas, Lda.", answered = false)

        val section = briefing(tenant)!!

        assertThat(section.status).isEqualTo(BriefingStatus.ATTENTION)
        assertThat(section.text()).contains("as perguntas de âmbito ainda não foram respondidas")
        assertThat(section.nextActions.single().label).isEqualTo("Concluir o âmbito regulatório")
        assertThat(section.nextActions.single().route).isEqualTo("organization/scope")
    }

    @Test
    fun `the briefing never shows people, contacts, the NIF or the name`() {
        val tenant = registered("Componentes Águeda, Lda.")

        val section = briefing(tenant)!!

        val everything = section.text() + section.nextActions.joinToString { it.label + it.reason }
        assertThat(everything).doesNotContain("Rui Santos", "912345678", "234600120", "geral@compagueda.pt", "NIF", "Componentes Águeda")
    }

    @Test
    fun `the briefing is null without permission, for another organization and before registration`() {
        val mine = registered("A Minha Empresa, Lda.")
        val other = registered("Outra Empresa, S.A.")

        assertThat(briefing(mine, granted = arrayOf("task:read"))).isNull()
        assertThat(briefing(mine, requestTenant = other)).isNull()
        assertThat(briefing(TenantId(UUID.randomUUID()))).isNull()
    }
}
