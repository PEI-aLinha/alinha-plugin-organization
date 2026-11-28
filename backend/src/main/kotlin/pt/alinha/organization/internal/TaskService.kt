package pt.alinha.organization.internal

import org.slf4j.LoggerFactory
import org.springframework.context.ApplicationEventPublisher
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.audit.AuditTrail
import pt.alinha.core.tenant.CorrelationContext
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.api.TaskApi
import pt.alinha.organization.api.TaskAssignment
import pt.alinha.organization.api.TaskStatus
import pt.alinha.organization.api.TaskView
import pt.alinha.organization.events.TaskAssigned
import pt.alinha.organization.events.TaskCompleted
import pt.alinha.organization.internal.persistence.TaskEntity
import pt.alinha.organization.internal.persistence.TaskRepository
import java.time.Instant
import java.util.UUID

internal const val TASK_ENTITY_TYPE = "task"
internal const val TASK_ASSIGNED = "organization.task-assigned"
internal const val TASK_UNASSIGNED = "organization.task-unassigned"
internal const val TASK_COMPLETED = "organization.task-completed"

private val TYPE = Regex("^[a-z][a-z0-9-]{0,49}$")
/** A path inside the client area (`assessment/<id>`): no scheme, host, dots or query, so it cannot lead elsewhere. */
private val LINK = Regex("^[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*$")
private const val MAX_REFERENCE = 200
private const val MAX_TYPE_LABEL = 60
private const val MAX_TITLE = 200
private const val MAX_LINK = 300
private const val MAX_ASSIGNEE = 255
/** Namespace of the per-work advisory lock key, so it cannot collide with other advisory locks. */
private const val ASSIGN_LOCK = "organization.task-assign"

/**
 * [TaskApi] for other plugins and the "my tasks" list (organization#7). The audit details hold ids and the
 * assignee's `sub` only, not the title (free text from the calling plugin).
 */
@Service
class TaskService(
    private val tasks: TaskRepository,
    private val audit: AuditTrail,
    private val events: ApplicationEventPublisher,
    private val tenants: TenantContext,
    private val correlation: CorrelationContext,
    private val jdbc: JdbcTemplate,
) : TaskApi {

    private val log = LoggerFactory.getLogger(javaClass)

    @Transactional
    override fun assign(assignment: TaskAssignment): TaskView {
        val valid = validated(assignment)
        val now = Instant.now()
        lockWork(valid.type, valid.reference)
        val existing = tasks.findByTypeAndReference(valid.type, valid.reference)
        val previousAssignee = existing?.assignee
        val (task, change) = if (existing == null) {
            val created = TaskEntity(UUID.randomUUID(), valid.type, valid.reference, valid.typeLabel, valid.title, valid.link, valid.assigneeId, valid.dueDate, now)
            tasks.save(created) to TaskEntity.Change.ASSIGNMENT
        } else {
            existing to existing.reassign(valid.typeLabel, valid.title, valid.link, valid.assigneeId, valid.dueDate, now)
        }
        if (change == TaskEntity.Change.NONE) return task.toView()
        audit.record(
            TASK_ASSIGNED, TASK_ENTITY_TYPE, task.id.toString(),
            mapOf(
                "type" to task.type, "reference" to task.reference, "assignee" to task.assignee,
                "previousAssignee" to previousAssignee?.takeIf { it != task.assignee }, "dueDate" to task.dueDate?.toString(),
            ),
        )
        // New work or a new deadline for the assignee; a new title, label or link alone must not send another e-mail.
        if (change == TaskEntity.Change.ASSIGNMENT || change == TaskEntity.Change.DUE_DATE) {
            events.publishEvent(
                TaskAssigned(tenants.current(), correlation.current(), task.id, task.type, task.reference, task.assignee, task.dueDate),
            )
        }
        return task.toView()
    }

    @Transactional
    override fun unassign(type: String, reference: String) {
        val task = tasks.findByTypeAndReference(type.trim(), reference.trim())
            ?: return log.debug("No task to unassign for {} {}", type, reference)
        tasks.delete(task)
        audit.record(
            TASK_UNASSIGNED, TASK_ENTITY_TYPE, task.id.toString(),
            mapOf("type" to task.type, "reference" to task.reference, "assignee" to task.assignee),
        )
    }

    @Transactional
    override fun complete(type: String, reference: String) {
        val task = tasks.findByTypeAndReference(type.trim(), reference.trim())
            ?: return log.debug("No task to complete for {} {}", type, reference)
        if (!task.complete(Instant.now())) return
        audit.record(
            TASK_COMPLETED, TASK_ENTITY_TYPE, task.id.toString(),
            mapOf("type" to task.type, "reference" to task.reference, "assignee" to task.assignee),
        )
        events.publishEvent(TaskCompleted(tenants.current(), correlation.current(), task.id, task.type, task.reference, task.assignee))
    }

    @Transactional(readOnly = true)
    override fun tasks(type: String): List<TaskView> = tasks.findByType(type.trim()).map { it.toView() }

    /** The caller's tasks in the current tenant: open ones first, by due date (none last), then the done ones. */
    @Transactional(readOnly = true)
    fun mine(subject: String): List<TaskView> =
        tasks.findByAssignee(subject).map { it.toView() }.sortedWith(
            compareBy<TaskView> { it.status != TaskStatus.OPEN }
                .thenBy(nullsLast()) { if (it.status == TaskStatus.OPEN) it.dueDate else null }
                .thenByDescending { it.completedAt ?: it.assignedAt },
        )

    /**
     * Find-then-insert is not atomic: two first assignments of the same work would both find nothing, and the second
     * insert would break `task_work_uq` (a 500 where the API promises "assigning again reassigns"). A lock held until
     * this transaction ends makes the second wait, then find the first one's task. In READ COMMITTED the lookup after
     * the lock sees the row the first transaction committed.
     */
    private fun lockWork(type: String, reference: String) {
        jdbc.query("select pg_advisory_xact_lock(hashtextextended(?, 0))", { _ -> },
            "$ASSIGN_LOCK:${tenants.current().value}:$type:$reference")
    }

    private fun validated(a: TaskAssignment): TaskAssignment {
        val type = a.type.trim()
        require(TYPE.matches(type)) { "Task type must be kebab-case, at most 50 characters" }
        val typeLabel = a.typeLabel.trim()
        val reference = a.reference.trim()
        val title = a.title.trim()
        val assignee = a.assigneeId.trim()
        val link = a.link?.trim()
        require(reference.length in 1..MAX_REFERENCE) { "Task reference must have 1 to $MAX_REFERENCE characters" }
        require(typeLabel.length in 1..MAX_TYPE_LABEL) { "Task type label must have 1 to $MAX_TYPE_LABEL characters" }
        require(title.length in 1..MAX_TITLE) { "Task title must have 1 to $MAX_TITLE characters" }
        require(assignee.length in 1..MAX_ASSIGNEE) { "Task assignee must have 1 to $MAX_ASSIGNEE characters" }
        require(link == null || (link.length <= MAX_LINK && LINK.matches(link))) {
            "Task link must be a path relative to the client area, at most $MAX_LINK characters"
        }
        return a.copy(type = type, typeLabel = typeLabel, reference = reference, title = title, assigneeId = assignee, link = link)
    }
}

internal fun TaskEntity.toView() =
    TaskView(id, type, typeLabel, reference, title, link, assignee, dueDate, status, assignedAt, completedAt)
