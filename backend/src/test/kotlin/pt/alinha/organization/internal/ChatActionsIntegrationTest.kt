package pt.alinha.organization.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.internal.AssistantActions
import pt.alinha.core.aigateway.internal.AssistantToolRegistry
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.OrganizationPlugin
import pt.alinha.organization.api.TaskApi
import pt.alinha.organization.api.TaskAssignment
import pt.alinha.organization.api.TaskView
import pt.alinha.pluginapi.TenantId
import java.time.LocalDate
import java.util.UUID

private const val PROFILE = "/api/organization/profile"
private const val ANSWERS = "/api/organization/scope/answers"
private const val TASKS = "/api/organization/tasks"
private const val MEMBERS = "/api/organization/members"
private const val INVITATIONS = "/api/organization/invitations"

private fun grants(role: String): Set<String> = OrganizationPlugin().manifest.rolePermissions.getValue(role)

private fun permissionsOf(granted: Set<String>) = object : Permissions {
    override fun has(resource: String, action: String) = "$resource:$action" in granted
}

/**
 * Phase 3 of the chat: the flat PATCH endpoints the assistant's cards call (profile, scope answers), the read tools of the
 * team, and the cards for the task, member and invitation operations, end to end with the endpoints' own checks.
 */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class ChatActionsIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) {
            OrganizationDatabase.register(registry)
            registry.add("alinha.provisioning.max-per-client-per-hour") { 1_000 }
        }
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var identity: FakeIdentityDirectory
    @Autowired private lateinit var directory: FakeIdentityMembership
    @Autowired private lateinit var users: FakeUserDirectory
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tools: List<AssistantTool>
    @Autowired private lateinit var providers: List<AssistantActionProvider>
    @Autowired private lateinit var taskApi: TaskApi
    @Autowired private lateinit var tx: TransactionTemplate

    private var tenant = TenantId(UUID.randomUUID())
    private lateinit var officer: String

    @BeforeEach
    fun organization() {
        officer = UUID.randomUUID().toString()
        identity.assigned.clear()
        mvc.post("/api/organization/registration") {
            header("Authorization", "Bearer registrant.${UUID.randomUUID()}")
            contentType = MediaType.APPLICATION_JSON
            content = """{"name": "Componentes Águeda, Lda.", "nif": "${freshNif()}", "cae": "29320", "sector": "industria",
                "subsector": "automoveis", "services": "Fabrico de componentes para a indústria automóvel.",
                "employees": 120, "turnover": 18500000,
                "address": {"street": "Rua da Zona Industrial, 45", "postalCode": "3750-750", "city": "Águeda"},
                "contacts": {"phone": "234600120", "email": "geral@compagueda.pt"},
                "permanentContact": {"name": "Rui Santos", "phone": "912345678"}}"""
        }.andExpect { status { isCreated() } }
        tenant = identity.assigned.single().second
        directory.add(officer, tenant, "responsible")
    }

    @AfterEach
    fun reset() = users.reset()

    private fun freshNif(): String {
        val base = (10_000_000 + (Math.random() * 89_999_999).toInt()).toString()
        val sum = base.mapIndexed { i, c -> c.digitToInt() * (9 - i) }.sum()
        val rest = sum % 11
        return base + (if (rest < 2) 0 else 11 - rest)
    }

    private fun bearer(role: String, sub: String = officer) = "Bearer $role.$sub.${tenant.value}"

    private fun profile(): String = mvc.get(PROFILE) { header("Authorization", bearer("responsible")) }
        .andReturn().response.contentAsString

    private fun patchProfile(body: String, role: String = "responsible"): ResultActionsDsl = mvc.patch(PROFILE) {
        header("Authorization", bearer(role))
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun answerQuestion(question: String, answer: String, role: String = "responsible"): ResultActionsDsl = mvc.patch(ANSWERS) {
        header("Authorization", bearer(role))
        contentType = MediaType.APPLICATION_JSON
        content = """{"question": "$question", "answer": "$answer"}"""
    }

    private fun answersCount(action: String) = jdbc.queryForObject(
        "select count(*) from audit.audit_event where tenant_id = ?::uuid and action = ?", Long::class.java, tenant.value.toString(), action,
    )!!

    private fun run(name: String, role: String, subject: String? = officer, requestTenant: TenantId = tenant): AssistantToolResult? {
        RequestContextHolder.resetRequestAttributes()
        val caller = AssistantCaller(tenant, permissionsOf(grants(role)), subject)
        return tenants.runAs(requestTenant) { tx.execute { tools.single { it.spec.name == name }.call(caller, emptyMap()) } }
    }

    private fun actions(role: String) = AssistantActions(providers, permissionsOf(grants(role)))

    private fun assign(reference: String, due: LocalDate? = null): TaskView {
        RequestContextHolder.resetRequestAttributes()
        return tenants.runAs(tenant) {
            tx.execute { taskApi.assign(TaskAssignment("assessment-question", "Pergunta da avaliação", reference, "Responder $reference", "ana-$reference", due, null)) }!!
        }
    }

    private fun card(id: String, entityParam: String, entity: Any, role: String, shown: List<pt.alinha.core.aigateway.AssistantEntity>, extra: Map<String, Any> = emptyMap()) =
        actions(role).validate(listOf(mapOf("actionId" to id, "params" to (mapOf(entityParam to entity) + extra))), listOf(id), shown)

    // --- PATCH /profile ---

    @Test
    fun `patching the profile changes only the fields sent, needs no version and keeps the personal data`() {
        val before = profile()

        patchProfile("""{"services": "Fabrico e montagem de componentes.", "employees": 80}""").andExpect {
            status { isOk() }
            jsonPath("$.services") { value("Fabrico e montagem de componentes.") }
            jsonPath("$.employees") { value(80) }
            jsonPath("$.turnover") { value(18500000) }
            jsonPath("$.sector") { value("industria") }
            jsonPath("$.nif") { value(JsonPath.read<String>(before, "$.nif")) }
            jsonPath("$.contacts.email") { value("geral@compagueda.pt") }
            jsonPath("$.address.street") { value("Rua da Zona Industrial, 45") }
            jsonPath("$.version") { value(JsonPath.read<Int>(before, "$.version") + 1) }
        }
        // And again, with whatever version the server now holds: still no version needed.
        patchProfile("""{"turnover": 9000000}""").andExpect { status { isOk() }; jsonPath("$.turnover") { value(9000000) } }
    }

    @Test
    fun `a profile patch is audited like an update, with the changed field names and no values`() {
        patchProfile("""{"cae": "29310"}""").andExpect { status { isOk() } }

        val details = jdbc.queryForObject(
            "select details::text from audit.audit_event where tenant_id = ?::uuid and action = 'organization.updated'",
            String::class.java, tenant.value.toString(),
        )
        assertThat(details).contains("\"changed\"").contains("cae").doesNotContain("29310")
    }

    @Test
    fun `a profile patch with no field or with a wrong one is refused and changes nothing`() {
        patchProfile("{}").andExpect { status { isUnprocessableContent() } }
        patchProfile("""{"employees": 0}""").andExpect { status { isUnprocessableContent() } }
        patchProfile("""{"sector": "nao-existe"}""").andExpect { status { isUnprocessableContent() } }
        // A new sector with subsectors needs one of them: the old subsector does not belong to it.
        patchProfile("""{"sector": "energia"}""").andExpect { status { isUnprocessableContent() } }
        patchProfile("""{"sector": "saude"}""").andExpect { status { isOk() }; jsonPath("$.subsector") { value(null) } }
    }

    @Test
    fun `a profile patch ignores the personal fields it is not meant to carry`() {
        patchProfile("""{"nif": "123456789", "contacts": {"email": "outro@x.pt"}, "name": "Outra", "services": "Serviços novos e atualizados."}""")
            .andExpect { status { isOk() }; jsonPath("$.contacts.email") { value("geral@compagueda.pt") }; jsonPath("$.name") { value("Componentes Águeda, Lda.") } }
    }

    @Test
    fun `an analyst and a consultant of no client may not patch the profile, and nothing is written`() {
        val before = profile()
        patchProfile("""{"employees": 5}""", role = "analyst").andExpect { status { isForbidden() } }
        mvc.patch(PROFILE) {
            header("Authorization", "Bearer registrant.${UUID.randomUUID()}")
            contentType = MediaType.APPLICATION_JSON
            content = """{"employees": 5}"""
        }.andExpect { status { is4xxClientError() } }
        assertThat(profile()).isEqualTo(before)
    }

    @Test
    fun `a profile patch only ever reaches the organization of the token`() {
        val untouched = tenant
        organization()
        patchProfile("""{"employees": 7}""").andExpect { status { isOk() } }
        val employees = jdbc.queryForList(
            "select employees from organization.organization_profile where tenant_id = ?::uuid", Int::class.java, untouched.value.toString(),
        )
        assertThat(employees).containsExactly(120)
    }

    // --- PATCH /scope/answers ---

    private fun saveFirstAnswers() = mvc.put(ANSWERS) {
        header("Authorization", bearer("responsible"))
        contentType = MediaType.APPLICATION_JSON
        content = """{"publicBody": false,
            "nis2": {"entityTypes": ["MOTOR_VEHICLE_MANUFACTURING"], "criticalEntity": false, "significantImpact": false, "higherEducation": false},
            "gdpr": {"processesPersonalData": true, "regularOrRiskyProcessing": true},
            "aiAct": {"usesAiSystems": true, "providesAiSystems": false}}"""
    }.andExpect { status { isOk() } }

    @Test
    fun `answering one scope question keeps every other answer and needs no version`() {
        saveFirstAnswers()

        answerQuestion("criticalEntity", "yes").andExpect {
            status { isOk() }
            jsonPath("$.answers.nis2.criticalEntity") { value(true) }
            jsonPath("$.answers.nis2.entityTypes[0]") { value("MOTOR_VEHICLE_MANUFACTURING") }
            jsonPath("$.answers.gdpr.regularOrRiskyProcessing") { value(true) }
            jsonPath("$.answers.aiAct.usesAiSystems") { value(true) }
            jsonPath("$.answers.publicBody") { value(false) }
        }
        answerQuestion("publicBody", "yes").andExpect { status { isOk() }; jsonPath("$.answers.publicBody") { value(true) } }
        assertThat(answersCount("organization.scope-answered")).isEqualTo(3) // the first save, then two answers
    }

    @Test
    fun `answering no to a gate question also clears the follow-ups that depended on it`() {
        saveFirstAnswers()

        answerQuestion("processesPersonalData", "no").andExpect {
            status { isOk() }
            jsonPath("$.answers.gdpr.processesPersonalData") { value(false) }
            jsonPath("$.answers.gdpr.regularOrRiskyProcessing") { value(false) }
        }
        answerQuestion("usesAiSystems", "no").andExpect { status { isOk() }; jsonPath("$.answers.aiAct.usesAiSystems") { value(false) } }
    }

    @Test
    fun `answering the same thing again changes and records nothing`() {
        saveFirstAnswers()
        answerQuestion("publicBody", "no").andExpect { status { isOk() } }
        assertThat(answersCount("organization.scope-answered")).isEqualTo(1)
    }

    @Test
    fun `an unknown question, a bad answer or no answers yet is refused`() {
        answerQuestion("publicBody", "yes").andExpect { status { isUnprocessableContent() } } // nothing answered yet: the page's form
        saveFirstAnswers()
        answerQuestion("nope", "yes").andExpect { status { isUnprocessableContent() } }
        answerQuestion("publicBody", "maybe").andExpect { status { isUnprocessableContent() } }
        answerQuestion("publicBody", "true").andExpect { status { isUnprocessableContent() } }
    }

    @Test
    fun `an analyst may not answer scope questions`() {
        saveFirstAnswers()
        answerQuestion("publicBody", "yes", role = "analyst").andExpect { status { isForbidden() } }
    }

    // --- tasks ---

    private fun teamTasks() = run("list_team_tasks", "responsible")!!.entities

    @Test
    fun `a card changes the due date of a listed team task, and the endpoint applies it`() {
        val task = assign("q1", due = LocalDate.of(2999, 1, 1))

        val cards = card("set-task-due-date", "taskId", task.id.toString(), "responsible", teamTasks(), mapOf("dueDate" to "2999-02-02"))

        assertThat(cards).hasSize(1)
        val action = cards.single()
        assertThat(action.summary).isEqualTo("Mudar o prazo da tarefa «Responder q1» para 2999-02-02.")
        assertThat(action.request!!.method to action.request!!.path).isEqualTo("PATCH" to "$TASKS/${task.id}".removePrefix("/api"))
        mvc.patch("/api" + action.request!!.path) {
            header("Authorization", bearer("responsible"))
            contentType = MediaType.APPLICATION_JSON
            content = """{"dueDate": "2999-02-02"}"""
        }.andExpect { status { isOk() }; jsonPath("$.dueDate") { value("2999-02-02") } }
    }

    @Test
    fun `a card cancels a listed team task and warns what that does, then the task is gone from the list`() {
        val task = assign("q1")

        val action = card("cancel-task", "taskId", task.id.toString(), "responsible", teamTasks()).single()

        assertThat(action.summary).startsWith("Cancelar a tarefa «Responder q1».").contains("avisada", "delegada")
        mvc.delete("/api" + action.request!!.path) { header("Authorization", bearer("responsible")) }.andExpect { status { isNoContent() } }
        assertThat(run("list_team_tasks", "responsible")?.entities.orEmpty().map { it.id }).doesNotContain(task.id.toString())
    }

    @Test
    fun `task cards need a team task a tool showed, and the manage permission`() {
        val task = assign("q1")

        assertThat(card("cancel-task", "taskId", task.id.toString(), "responsible", emptyList())).isEmpty()
        assertThat(card("cancel-task", "taskId", task.id.toString(), "analyst", teamTasks())).isEmpty()
        assertThat(actions("analyst").allowed().map { it.id }).doesNotContain("cancel-task", "set-task-due-date", "remove-member", "revoke-invitation")
        assertThat(actions("responsible").allowed().map { it.id })
            .contains("cancel-task", "set-task-due-date", "remove-member", "revoke-invitation", "update-organization-profile", "answer-scope-question")
        mvc.delete("$TASKS/${task.id}") { header("Authorization", bearer("analyst")) }.andExpect { status { isForbidden() } }
    }

    // --- members and invitations ---

    @Test
    fun `list_members names the analysts as records by first name and role, with no e-mail, and the officer as no record`() {
        val analyst = UUID.randomUUID().toString()
        directory.add(analyst, tenant, "analyst")

        val result = run("list_members", "responsible")!!

        assertThat(result.entities).hasSize(1)
        assertThat(result.entities.single().type).isEqualTo("member")
        assertThat(result.entities.single().id).isEqualTo(analyst)
        assertThat(result.entities.single().label).isEqualTo("Pessoa (analista)")
        assertThat(result.facts.joinToString { it.label + it.value }).doesNotContain("@", "empresa.pt")
        assertThat(result.facts.single { it.value.contains("analista") }.value).endsWith("id=$analyst")
        assertThat(result.facts.first().value).isEqualTo("2")
    }

    @Test
    fun `list_members and list_invitations are for who manages the team, in their own organization only`() {
        directory.add(UUID.randomUUID().toString(), tenant, "analyst")
        invite("alguem@empresa.pt")

        assertThat(run("list_members", "analyst")).isNull()
        assertThat(run("list_invitations", "analyst")).isNull()
        assertThat(run("list_members", "consultant")).isNull()
        assertThat(run("list_members", "responsible", requestTenant = TenantId(UUID.randomUUID()))).isNull()
        assertThat(run("list_invitations", "responsible", requestTenant = TenantId(UUID.randomUUID()))).isNull()
        val registry = AssistantToolRegistry(tools)
        fun offered(role: String) = registry.offered(AssistantCaller(tenant, permissionsOf(grants(role)), "sub")).map { it.spec.name }
        assertThat(offered("responsible")).contains("list_members", "list_invitations")
        assertThat(offered("analyst")).doesNotContain("list_members", "list_invitations")
    }

    private fun invite(email: String): String {
        val body = mvc.post(INVITATIONS) {
            header("Authorization", bearer("responsible"))
            contentType = MediaType.APPLICATION_JSON
            content = """{"email": "$email"}"""
        }.andExpect { status { isCreated() } }.andReturn().response.contentAsString
        return JsonPath.read(body, "$.id")
    }

    @Test
    fun `list_invitations gives the pending ones as records without the e-mail, and revoking one by card works`() {
        val id = invite("convidado-${UUID.randomUUID()}@empresa.pt")

        val result = run("list_invitations", "responsible")!!

        assertThat(result.entities.single().type).isEqualTo("invitation")
        assertThat(result.entities.single().id).isEqualTo(id)
        assertThat(result.entities.single().label).startsWith("Convite de analista de ")
        assertThat(result.facts.joinToString { it.label + it.value }).doesNotContain("@", "convidado")
        assertThat(result.facts.last().value).endsWith("id=$id")
        val action = card("revoke-invitation", "invitationId", id, "responsible", result.entities).single()
        assertThat(action.summary).contains("Cancelar o convite").contains("deixa de funcionar")
        mvc.delete("/api" + action.request!!.path) { header("Authorization", bearer("responsible")) }.andExpect { status { isNoContent() } }
        assertThat(run("list_invitations", "responsible")).isNull()
        mvc.get(INVITATIONS) { header("Authorization", bearer("responsible")) }.andExpect { jsonPath("$.length()") { value(0) } }
    }

    @Test
    fun `removing an analyst by card is reinforced, needs a member a tool showed and frees the access`() {
        val analyst = UUID.randomUUID().toString()
        directory.add(analyst, tenant, "analyst")
        val shown = run("list_members", "responsible")!!.entities

        assertThat(card("remove-member", "memberId", analyst, "responsible", emptyList())).isEmpty()
        assertThat(card("remove-member", "memberId", officer, "responsible", shown)).isEmpty() // the officer is no record
        val action = card("remove-member", "memberId", analyst, "responsible", shown).single()
        assertThat(action.summary).contains("Pessoa (analista)", "perde logo o acesso", "não é possível desfazer")
        mvc.delete("/api" + action.request!!.path) { header("Authorization", bearer("analyst", analyst)) }.andExpect { status { isForbidden() } }
        mvc.delete("/api" + action.request!!.path) { header("Authorization", bearer("responsible")) }.andExpect { status { isNoContent() } }
        mvc.get(MEMBERS) { header("Authorization", bearer("responsible")) }.andExpect { jsonPath("$.length()") { value(1) } }
    }
}
