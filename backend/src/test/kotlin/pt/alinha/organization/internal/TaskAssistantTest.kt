package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.post
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantEntity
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

private const val TASKS = "/api/organization/tasks"
private const val QUESTION = "assessment-question"

private fun role(name: String): Set<String> = OrganizationPlugin().manifest.rolePermissions.getValue(name)

private fun permissions(granted: Set<String>) = object : Permissions {
    override fun has(resource: String, action: String) = "$resource:$action" in granted
}

/**
 * What the assistant may do with tasks (ADR 0023): the read tools show a task only to who may see it, with the records
 * (`task`, `team-task`) its actions may name, and the two actions are cards that call the task endpoints with the
 * person's own session, so the endpoint's permission and the assignee check apply.
 */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class TaskAssistantTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = OrganizationDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tools: List<AssistantTool>
    @Autowired private lateinit var providers: List<AssistantActionProvider>
    @Autowired private lateinit var taskApi: TaskApi
    @Autowired private lateinit var tx: TransactionTemplate

    private val tenant = TenantId(UUID.randomUUID())
    private val officer = "rui-${UUID.randomUUID()}"
    private val ana = "ana-${UUID.randomUUID()}"
    private val bruno = "bruno-${UUID.randomUUID()}"

    private fun assign(reference: String, assignee: String, title: String = "Responder à pergunta $reference", due: LocalDate? = null, on: TenantId = tenant): TaskView {
        RequestContextHolder.resetRequestAttributes()
        return tenants.runAs(on) {
            tx.execute { taskApi.assign(TaskAssignment(QUESTION, "Pergunta da avaliação", reference, title, assignee, due, null)) }!!
        }
    }

    private fun run(
        name: String,
        role: String,
        subject: String?,
        args: Map<String, Any?> = emptyMap(),
        on: TenantId = tenant,
        requestTenant: TenantId = on,
    ): AssistantToolResult? {
        RequestContextHolder.resetRequestAttributes()
        val caller = AssistantCaller(on, permissions(role(role)), subject)
        return tenants.runAs(requestTenant) { tx.execute { tools.single { it.spec.name == name }.call(caller, args) } }
    }

    private fun actions(granted: Set<String>) = AssistantActions(providers, permissions(granted))

    private fun token(role: String, subject: String) = "Bearer $role.$subject.${tenant.value}"

    private fun proposal(action: String, task: Any) = listOf(mapOf("actionId" to action, "params" to mapOf("taskId" to task)))

    @Test
    fun `the tools are offered by the task permissions of each role`() {
        val registry = AssistantToolRegistry(tools)
        fun offered(role: String) = registry.offered(AssistantCaller(tenant, permissions(role(role)), "sub")).map { it.spec.name }
            .filter { it in setOf("list_my_tasks", "get_task", "list_team_tasks") }

        assertThat(offered("responsible")).containsExactly("get_task", "list_my_tasks", "list_team_tasks")
        assertThat(offered("analyst")).containsExactly("get_task", "list_my_tasks")
        assertThat(offered("consultant")).isEmpty()
    }

    @Test
    fun `list_my_tasks names the caller's open tasks as records, with a cut title, and not the done ones`() {
        val long = "Responder a uma pergunta sobre: " + "x".repeat(150)
        val mine = assign("q1", ana, due = LocalDate.of(2999, 1, 1))
        val cut = assign("q2", ana, title = long)
        val done = assign("q3", ana)
        assign("q4", bruno)
        RequestContextHolder.resetRequestAttributes()
        tenants.runAs(tenant) { tx.execute { taskApi.complete(QUESTION, "q3") } }

        val entities = run("list_my_tasks", "analyst", ana)!!.entities

        assertThat(entities.map { it.id }).containsExactlyInAnyOrder(mine.id.toString(), cut.id.toString())
        assertThat(entities).allMatch { it.type == "task" && it.label.length <= 80 }
        assertThat(entities.single { it.id == mine.id.toString() }.label).isEqualTo("Responder à pergunta q1")
        assertThat(entities.map { it.id }).doesNotContain(done.id.toString())
    }

    @Test
    fun `get_task gives the caller's own task without assignee or link, and nothing for someone else's`() {
        val own = assign("q1", ana, due = LocalDate.of(2999, 1, 1))
        val other = assign("q2", bruno)

        val result = run("get_task", "analyst", ana, mapOf("taskId" to own.id.toString()))!!

        assertThat(result.facts.map { it.label to it.value }).containsExactly(
            "Responder à pergunta q1" to "tipo: Pergunta da avaliação; estado: aberta; prazo: 2999-01-01; id=${own.id}",
        )
        assertThat(result.facts.joinToString { it.label + it.value }).doesNotContain(ana, bruno, "link")
        assertThat(result.entities).containsExactly(AssistantEntity("task", own.id.toString(), "Responder à pergunta q1"))
        assertThat(run("get_task", "analyst", ana, mapOf("taskId" to other.id.toString()))).isNull()
        assertThat(run("get_task", "analyst", ana, mapOf("taskId" to "not-a-uuid"))).isNull()
        assertThat(run("get_task", "analyst", ana, mapOf("taskId" to UUID.randomUUID().toString()))).isNull()
        assertThat(run("get_task", "analyst", null, mapOf("taskId" to own.id.toString()))).isNull()
    }

    @Test
    fun `get_task gives the designated officer any task of the organization, as a team task, and none of another one`() {
        val others = assign("q2", bruno)
        val foreign = assign("q9", bruno, on = TenantId(UUID.randomUUID()))

        val result = run("get_task", "responsible", officer, mapOf("taskId" to others.id.toString()))!!

        assertThat(result.entities).containsExactly(AssistantEntity("team-task", others.id.toString(), "Responder à pergunta q2"))
        assertThat(run("get_task", "responsible", officer, mapOf("taskId" to foreign.id.toString()))).isNull()
        assertThat(run("get_task", "responsible", officer, mapOf("taskId" to others.id.toString()), requestTenant = TenantId(UUID.randomUUID()))).isNull()
    }

    @Test
    fun `list_team_tasks gives the officer the open tasks without their assignees, and nobody else`() {
        val q1 = assign("q1", ana)
        val q2 = assign("q2", bruno)
        assign("q9", ana, on = TenantId(UUID.randomUUID()))

        val result = run("list_team_tasks", "responsible", officer)!!

        assertThat(result.facts.first().value).isEqualTo("2")
        assertThat(result.facts.joinToString { it.label + it.value }).doesNotContain(ana, bruno)
        assertThat(result.entities.map { it.type }.toSet()).containsExactly("team-task")
        assertThat(result.entities.map { it.id }).containsExactlyInAnyOrder(q1.id.toString(), q2.id.toString())
        assertThat(run("list_team_tasks", "analyst", ana)).isNull()
        assertThat(run("list_team_tasks", "consultant", "c")).isNull()
    }

    @Test
    fun `the core accepts both actions with the endpoints' own permissions and a record param`() {
        val specs = actions(setOf("task:read", "task:manage")).all().associateBy { it.id }

        val complete = specs.getValue("complete-task")
        assertThat(complete.permission!!.resource to complete.permission!!.action).isEqualTo("task" to "read")
        assertThat(complete.request!!.method to complete.request!!.path).isEqualTo("POST" to "/organization/tasks/{taskId}/complete")
        assertThat(complete.params.single().entity).isEqualTo("task")
        val remind = specs.getValue("remind-task")
        assertThat(remind.permission!!.resource to remind.permission!!.action).isEqualTo("task" to "manage")
        assertThat(remind.request!!.path).isEqualTo("/organization/tasks/{taskId}/remind")
        assertThat(remind.params.single().entity).isEqualTo("team-task")
    }

    @Test
    fun `completing a listed task is a card that names it, and confirming it marks it done for its assignee`() {
        val task = assign("q1", ana, title = "Rever a política de cópias")
        val listed = run("list_my_tasks", "analyst", ana)!!.entities

        val card = actions(role("analyst")).validate(proposal("complete-task", task.id.toString()), listOf("complete-task"), listed).single()

        assertThat(card.summary).isEqualTo("Marcar a tarefa «Rever a política de cópias» como feita.")
        assertThat(card.details.map { it.value }).containsExactly("Rever a política de cópias")
        assertThat(card.request!!.method to card.request!!.path).isEqualTo("POST" to "/organization/tasks/${task.id}/complete")
        mvc.post("/api" + card.request!!.path) { header("Authorization", token("analyst", ana)) }.andExpect {
            status { isOk() }
            jsonPath("$.status") { value("done") }
        }
    }

    @Test
    fun `a card can be made by the exact title of a listed task`() {
        assign("q1", ana, title = "Rever a política de cópias")
        val listed = run("list_my_tasks", "analyst", ana)!!.entities

        val card = actions(role("analyst")).validate(proposal("complete-task", "Rever a política de cópias"), listOf("complete-task"), listed)

        assertThat(card).hasSize(1)
    }

    @Test
    fun `a task no tool showed in this turn gets no card, whatever its id`() {
        val task = assign("q1", ana)
        val shownOther = assign("q2", ana)
        val shown = run("get_task", "analyst", ana, mapOf("taskId" to shownOther.id.toString()))!!.entities

        assertThat(actions(role("analyst")).validate(proposal("complete-task", task.id.toString()), listOf("complete-task"), shown)).isEmpty()
        assertThat(actions(role("analyst")).validate(proposal("complete-task", task.id.toString()), listOf("complete-task"), emptyList())).isEmpty()
        assertThat(actions(role("analyst")).validate(proposal("complete-task", UUID.randomUUID().toString()), listOf("complete-task"), shown)).isEmpty()
    }

    @Test
    fun `reminding takes a team task, never one of the caller's own list, and the endpoint reminds its assignee`() {
        val task = assign("q1", ana, title = "Responder sobre o controlo X")
        val own = run("list_my_tasks", "responsible", officer)?.entities.orEmpty()
        val team = run("list_team_tasks", "responsible", officer)!!.entities
        val manager = actions(role("responsible"))

        assertThat(manager.validate(proposal("remind-task", task.id.toString()), listOf("remind-task"), own.map { it.copy(type = "task") })).isEmpty()
        val card = manager.validate(proposal("remind-task", task.id.toString()), listOf("remind-task"), team).single()

        assertThat(card.summary).isEqualTo("Enviar um lembrete sobre a tarefa «Responder sobre o controlo X».")
        mvc.post("/api" + card.request!!.path) { header("Authorization", token("responsible", officer)) }.andExpect { status { isOk() } }
        mvc.post("/api" + card.request!!.path) { header("Authorization", token("responsible", officer)) }.andExpect { status { isConflict() } }
    }

    @Test
    fun `an analyst is not offered the reminder, and the endpoint refuses it`() {
        val task = assign("q1", ana)
        val team = run("get_task", "responsible", officer, mapOf("taskId" to task.id.toString()))!!.entities

        assertThat(actions(role("analyst")).validate(proposal("remind-task", task.id.toString()), listOf("remind-task"), team)).isEmpty()
        assertThat(actions(role("analyst")).allowed().map { it.id }).contains("complete-task").doesNotContain("remind-task")
        assertThat(actions(role("responsible")).allowed().map { it.id }).contains("complete-task", "remind-task")
        assertThat(actions(role("consultant")).allowed().map { it.id }).doesNotContain("complete-task", "remind-task")
        mvc.post("$TASKS/${task.id}/remind") { header("Authorization", token("analyst", ana)) }.andExpect { status { isForbidden() } }
    }

    @Test
    fun `confirming a completion for a task that is not the caller's finds nothing`() {
        val others = assign("q2", bruno)
        val team = run("list_team_tasks", "responsible", officer)!!.entities

        // The officer may list it, but "complete" is the assignee's own step: the card needs a task of their own list.
        assertThat(actions(role("responsible")).validate(proposal("complete-task", others.id.toString()), listOf("complete-task"), team)).isEmpty()
        mvc.post("$TASKS/${others.id}/complete") { header("Authorization", token("responsible", officer)) }.andExpect { status { isNotFound() } }
    }
}
