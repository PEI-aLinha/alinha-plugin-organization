package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.context.event.EventListener
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.post
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.api.TaskApi
import pt.alinha.organization.api.TaskReminder
import pt.alinha.organization.api.TaskAssignment
import pt.alinha.organization.api.TaskStatus
import pt.alinha.organization.events.TaskAssigned
import pt.alinha.organization.events.TaskCancelled
import pt.alinha.organization.events.TaskCompleted
import pt.alinha.organization.events.TaskReminderRequested
import pt.alinha.pluginapi.TenantId
import java.time.LocalDate
import java.util.Collections
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionException

private const val TASKS = "/api/organization/tasks"
private const val QUESTION = "assessment-question"

/** Every task event, published on the thread that runs the work. */
class TeamTaskEvents {
    val published: MutableList<Any> = Collections.synchronizedList(mutableListOf())

    @EventListener fun on(event: TaskAssigned) { published += event }
    @EventListener fun on(event: TaskCompleted) { published += event }
    @EventListener fun on(event: TaskCancelled) { published += event }
    @EventListener fun on(event: TaskReminderRequested) { published += event }

    inline fun <reified T> of(): List<T> = synchronized(published) { published.filterIsInstance<T>() }
}

@TestConfiguration
class TeamTaskEventsConfig {
    @Bean fun teamTaskEvents() = TeamTaskEvents()
}

/** organization#39: the Designated Officer manages every task from the team page; organization#40: "Marcar como feita". */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
@Import(TeamTaskEventsConfig::class)
class TeamTaskIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = OrganizationDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var tasks: TaskApi
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tx: TransactionTemplate
    @Autowired private lateinit var events: TeamTaskEvents

    private val tenant = TenantId(UUID.randomUUID())
    private val officer = "rui-" + UUID.randomUUID()
    private val ana = "ana-" + UUID.randomUUID()
    private val bruno = "bruno-" + UUID.randomUUID()

    @BeforeEach
    fun clearEvents() = events.published.clear()

    private fun <T : Any> asTenant(tenantId: TenantId = tenant, block: () -> T): T =
        try {
            CompletableFuture.supplyAsync { tenants.runAs(tenantId) { tx.execute { block() }!! } }.join()
        } catch (e: CompletionException) {
            throw e.cause ?: e
        }

    private fun assign(reference: String, assignee: String = ana, due: LocalDate? = null, tenantId: TenantId = tenant) =
        asTenant(tenantId) {
            tasks.assign(TaskAssignment(QUESTION, "Pergunta da avaliação", reference, "Responder a $reference", assignee, due))
        }

    private fun token(role: String, subject: String, tenantId: TenantId = tenant) = "Bearer $role.$subject.${tenantId.value}"
    private fun asOfficer(tenantId: TenantId = tenant) = token("responsible", officer, tenantId)

    private fun audit(action: String): List<String> = jdbc.queryForList(
        "select details::text from audit.audit_event where tenant_id = ? and action = ?",
        String::class.java, tenant.value, action,
    ).requireNoNulls()

    @Test
    fun `the designated officer lists every task of the organization, open ones first`() {
        assign("q1", ana, LocalDate.of(2026, 12, 10))
        assign("q2", bruno, LocalDate.of(2026, 12, 5))
        assign("q3", ana, tenantId = TenantId(UUID.randomUUID()))

        mvc.get(TASKS) { header("Authorization", asOfficer()) }.andExpect {
            status { isOk() }
            jsonPath("$.length()") { value(2) }
            jsonPath("$[0].reference") { value("q2") }
            jsonPath("$[0].assigneeId") { value(bruno) }
            jsonPath("$[1].reference") { value("q1") }
        }
    }

    @Test
    fun `an analyst cannot list, change, cancel or remind other people's tasks`() {
        val task = assign("q1", bruno)
        val analyst = token("analyst", ana)

        mvc.get(TASKS) { header("Authorization", analyst) }.andExpect { status { isForbidden() } }
        mvc.patch("$TASKS/${task.id}") {
            header("Authorization", analyst); contentType = MediaType.APPLICATION_JSON; content = """{"dueDate":"2027-01-01"}"""
        }.andExpect { status { isForbidden() } }
        mvc.delete("$TASKS/${task.id}") { header("Authorization", analyst) }.andExpect { status { isForbidden() } }
        mvc.post("$TASKS/${task.id}/remind") { header("Authorization", analyst) }.andExpect { status { isForbidden() } }
    }

    @Test
    fun `a new due date is audited and published, so the assignee learns it`() {
        val task = assign("q1", ana, LocalDate.of(2026, 12, 10))

        mvc.patch("$TASKS/${task.id}") {
            header("Authorization", asOfficer()); contentType = MediaType.APPLICATION_JSON; content = """{"dueDate":"2026-12-20"}"""
        }.andExpect {
            status { isOk() }
            jsonPath("$.dueDate") { value("2026-12-20") }
        }

        assertThat(events.of<TaskAssigned>().last().dueDate).isEqualTo(LocalDate.of(2026, 12, 20))
        assertThat(audit(TASK_DUE_DATE_CHANGED)).singleElement().asString().contains("2026-12-20", ana)
    }

    @Test
    fun `a body without the due date is refused, and null removes it`() {
        val task = assign("q1", ana, LocalDate.of(2026, 12, 10))
        val patch = { body: String ->
            mvc.patch("$TASKS/${task.id}") { header("Authorization", asOfficer()); contentType = MediaType.APPLICATION_JSON; content = body }
        }

        patch("{}").andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.code") { value("VALIDATION_FAILED") }
        }
        assertThat(events.of<TaskAssigned>()).hasSize(1)

        patch("""{"dueDate":null}""").andExpect { status { isOk() } }
        assertThat(events.of<TaskAssigned>().last().dueDate).isNull()
        assertThat(audit(TASK_DUE_DATE_CHANGED)).hasSize(1)
    }

    @Test
    fun `cancelling removes the task from the analyst's list and tells the owning plugin`() {
        val task = assign("q1", ana)

        mvc.delete("$TASKS/${task.id}") { header("Authorization", asOfficer()) }.andExpect { status { isNoContent() } }

        mvc.get("$TASKS/mine") { header("Authorization", token("analyst", ana)) }.andExpect { jsonPath("$.length()") { value(0) } }
        assertThat(events.of<TaskCancelled>()).singleElement().extracting("reference", "assigneeId").containsExactly("q1", ana)
        assertThat(audit(TASK_CANCELLED)).hasSize(1)
    }

    @Test
    fun `a done task cannot be cancelled, and stays on the team page`() {
        val task = assign("q1", ana)
        asTenant { tasks.complete(QUESTION, "q1") }

        mvc.delete("$TASKS/${task.id}") { header("Authorization", asOfficer()) }.andExpect {
            status { isConflict() }
            jsonPath("$.code") { value("TASK_ALREADY_DONE") }
        }

        mvc.get(TASKS) { header("Authorization", asOfficer()) }.andExpect {
            jsonPath("$.length()") { value(1) }
            jsonPath("$[0].status") { value("done") }
        }
        assertThat(events.of<TaskCancelled>()).isEmpty()
        assertThat(audit(TASK_CANCELLED)).isEmpty()
    }

    @Test
    fun `another plugin reminds through TaskApi, once a day, and never for a done or missing task`() {
        assign("q1", ana, LocalDate.of(2026, 12, 10))

        assertThat(asTenant { tasks.remind(QUESTION, "q1") }).isEqualTo(TaskReminder.SENT)
        assertThat(asTenant { tasks.remind(QUESTION, "q1") }).isEqualTo(TaskReminder.TOO_SOON)
        assertThat(events.of<TaskReminderRequested>()).hasSize(1)
        assertThat(audit(TASK_REMINDED)).hasSize(1)

        assign("q2", ana)
        asTenant { tasks.complete(QUESTION, "q2") }
        assertThat(asTenant { tasks.remind(QUESTION, "q2") }).isEqualTo(TaskReminder.NO_OPEN_TASK)
        assertThat(asTenant { tasks.remind(QUESTION, "missing") }).isEqualTo(TaskReminder.NO_OPEN_TASK)
        assertThat(events.of<TaskReminderRequested>()).hasSize(1)
    }

    @Test
    fun `a reminder is published at most once a day, and never for a done task`() {
        val task = assign("q1", ana, LocalDate.of(2026, 12, 10))
        val remind = { mvc.post("$TASKS/${task.id}/remind") { header("Authorization", asOfficer()) } }

        remind().andExpect { status { isOk() } }
        remind().andExpect {
            status { isConflict() }
            jsonPath("$.code") { value("TASK_REMINDED_RECENTLY") }
        }
        assertThat(events.of<TaskReminderRequested>()).singleElement().extracting("assigneeId", "dueDate")
            .containsExactly(ana, LocalDate.of(2026, 12, 10))
        assertThat(audit(TASK_REMINDED)).hasSize(1)

        val done = assign("q2", ana)
        asTenant { tasks.complete(QUESTION, "q2") }
        mvc.post("$TASKS/${done.id}/remind") { header("Authorization", asOfficer()) }.andExpect {
            status { isConflict() }
            jsonPath("$.code") { value("TASK_ALREADY_DONE") }
        }
    }

    @Test
    fun `a task of another organization is not found`() {
        val elsewhere = assign("q1", ana, tenantId = TenantId(UUID.randomUUID()))

        mvc.delete("$TASKS/${elsewhere.id}") { header("Authorization", asOfficer()) }.andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("TASK_NOT_FOUND") }
        }
        mvc.post("$TASKS/${elsewhere.id}/remind") { header("Authorization", asOfficer()) }.andExpect { status { isNotFound() } }
    }

    @Test
    fun `the assignee marks their own task as done, once, and nobody else's`() {
        val mine = assign("q1", ana)
        val theirs = assign("q2", bruno)
        val asAna = token("analyst", ana)

        mvc.post("$TASKS/${mine.id}/complete") { header("Authorization", asAna) }.andExpect {
            status { isOk() }
            jsonPath("$.status") { value("done") }
        }
        mvc.post("$TASKS/${mine.id}/complete") { header("Authorization", asAna) }.andExpect { status { isOk() } }
        mvc.post("$TASKS/${theirs.id}/complete") { header("Authorization", asAna) }.andExpect { status { isNotFound() } }

        assertThat(events.of<TaskCompleted>()).singleElement().extracting("reference").isEqualTo("q1")
        assertThat(asTenant { tasks.tasks(QUESTION) }.single { it.reference == "q2" }.status).isEqualTo(TaskStatus.OPEN)
    }

    @Test
    fun `the organization's tasks page through with a stable order, and stay a plain array without parameters`() {
        (1..5).forEach { assign("q$it", if (it % 2 == 0) ana else bruno, LocalDate.of(2026, 12, it)) }
        assign("elsewhere", ana, tenantId = TenantId(UUID.randomUUID()))

        mvc.get(TASKS) { header("Authorization", asOfficer()) }.andExpect { jsonPath("$.length()") { value(5) } }
        mvc.get("$TASKS?page=1&pageSize=2") { header("Authorization", asOfficer()) }.andExpect {
            status { isOk() }
            jsonPath("$.total") { value(5) }
            jsonPath("$.items.length()") { value(2) }
            jsonPath("$.items[0].reference") { value("q3") }
            jsonPath("$.items[1].reference") { value("q4") }
        }
        mvc.get("$TASKS?page=9&pageSize=2") { header("Authorization", asOfficer()) }.andExpect {
            jsonPath("$.items.length()") { value(0) }
            jsonPath("$.total") { value(5) }
        }
        mvc.get("$TASKS?pageSize=101") { header("Authorization", asOfficer()) }.andExpect { status { isBadRequest() } }
    }

    @Test
    fun `an analyst is still refused the organization's tasks when paging`() {
        mvc.get("$TASKS?page=0&pageSize=5") { header("Authorization", token("analyst", ana)) }.andExpect { status { isForbidden() } }
    }
}
