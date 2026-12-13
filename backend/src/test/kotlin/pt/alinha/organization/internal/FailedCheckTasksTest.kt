package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import pt.alinha.core.tenant.IssuedInvitation
import pt.alinha.core.tenant.PendingInvitation
import pt.alinha.core.tenant.TenantMembership
import pt.alinha.core.tenant.TenantMember
import pt.alinha.organization.api.TaskApi
import pt.alinha.organization.api.TaskAssignment
import pt.alinha.organization.api.TaskReminder
import pt.alinha.organization.api.TaskStatus
import pt.alinha.organization.api.TaskView
import pt.alinha.pluginapi.EvidenceDescription
import pt.alinha.pluginapi.TenantId
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.UUID

/** A failed provider check becomes one task for the Designated Officer, and closes itself when the check passes. */
class FailedCheckTasksTest {
    private val today = LocalDate.of(2026, 12, 14)
    private val clock = Clock.fixed(today.atStartOfDay().toInstant(ZoneOffset.UTC), ZoneOffset.UTC)
    private val tasks = RecordingTaskApi()

    private fun service(members: List<TenantMember>) = FailedCheckTasks(tasks, FixedMembers(members), clock)

    private val rui = TenantMember("rui", "rui@example.pt", "Rui", "responsible")
    private val pedro = TenantMember("pedro", "pedro@example.pt", "Pedro", "analyst")

    private fun failed(subject: String = "acme/api", check: String = "branch_protection", domain: Boolean = false) =
        EvidenceDescription(subject, domain, check, failed = true, what = "A ramo principal pode ser alterado sem revisão.", why = "Uma alteração errada chega a produção.")

    private fun passed(subject: String = "acme/api", check: String = "branch_protection") =
        EvidenceDescription(subject, false, check, failed = false)

    @Test
    fun `a failed check gives the responsible a task with a due date two weeks away and a link to the integration`() {
        service(listOf(pedro, rui)).sync("code-repository", failed())

        val task = tasks.assigned.single()
        assertThat(task.assigneeId).isEqualTo("rui")
        assertThat(task.type).isEqualTo("organization-failed-check")
        assertThat(task.reference).isEqualTo("code-repository:acme/api:branch_protection")
        assertThat(task.dueDate).isEqualTo(today.plusDays(14))
        assertThat(task.link).isEqualTo("integrations/code-repository")
        assertThat(task.title).contains("A ramo principal pode ser alterado sem revisão.")
    }

    @Test
    fun `the same failure on a later collection does not move the due date`() {
        val service = service(listOf(rui))
        service.sync("code-repository", failed())
        service.sync("code-repository", failed())

        assertThat(tasks.assigned).hasSize(1)
    }

    @Test
    fun `a check that passes again closes its open task`() {
        val service = service(listOf(rui))
        service.sync("code-repository", failed())
        service.sync("code-repository", passed())

        assertThat(tasks.completed).containsExactly("organization-failed-check" to "code-repository:acme/api:branch_protection")
    }

    @Test
    fun `a check that passes with no task does nothing`() {
        service(listOf(rui)).sync("code-repository", passed())

        assertThat(tasks.assigned).isEmpty()
    }

    @Test
    fun `a failure that came back after being fixed gets a new task`() {
        val service = service(listOf(rui))
        service.sync("code-repository", failed())
        tasks.markAllDone()
        service.sync("code-repository", failed())

        assertThat(tasks.assigned).hasSize(2)
    }

    @Test
    fun `no responsible in the organization means no task`() {
        service(listOf(pedro)).sync("code-repository", failed())

        assertThat(tasks.assigned).isEmpty()
    }

    @Test
    fun `a domain check of the external surface points at the external surface page`() {
        service(listOf(rui)).sync("external-surface", failed(subject = "acme.pt", check = "dmarc", domain = true))

        assertThat(tasks.assigned.single().link).isEqualTo("integrations/external-surface")
    }

    @Test
    fun `a long explanation is cut to fit a task title`() {
        val long = failed().copy(what = "x".repeat(500))
        service(listOf(rui)).sync("code-repository", long)

        assertThat(tasks.assigned.single().title.length).isLessThanOrEqualTo(200)
    }
}

private class RecordingTaskApi : TaskApi {
    val assigned = mutableListOf<TaskAssignment>()
    val completed = mutableListOf<Pair<String, String>>()
    private val views = mutableListOf<TaskView>()

    override fun assign(assignment: TaskAssignment): TaskView {
        assigned += assignment
        val view = TaskView(
            UUID.randomUUID(), assignment.type, assignment.typeLabel, assignment.reference, assignment.title, assignment.link,
            assignment.assigneeId, assignment.dueDate, TaskStatus.OPEN, Instant.EPOCH, null,
        )
        views += view
        return view
    }

    override fun unassign(type: String, reference: String) { views.removeAll { it.type == type && it.reference == reference } }

    override fun complete(type: String, reference: String) {
        completed += type to reference
        views.replaceAll { if (it.type == type && it.reference == reference) it.copy(status = TaskStatus.DONE) else it }
    }

    override fun tasks(type: String): List<TaskView> = views.filter { it.type == type }

    override fun remind(type: String, reference: String) = TaskReminder.NO_OPEN_TASK

    fun markAllDone() = views.replaceAll { it.copy(status = TaskStatus.DONE) }
}

private class FixedMembers(private val all: List<TenantMember>) : TenantMembership {
    override fun invite(email: String): IssuedInvitation = error("not used")
    override fun pendingInvitations(): List<PendingInvitation> = emptyList()
    override fun revokeInvitation(invitationId: UUID) = error("not used")
    override fun acceptForCurrentUser(token: String): TenantId = error("not used")
    override fun members(): List<TenantMember> = all
    override fun removeAnalyst(subject: String) = error("not used")
}
