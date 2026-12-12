package pt.alinha.organization.internal

import org.slf4j.LoggerFactory
import org.springframework.context.ApplicationEventPublisher
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.audit.AuditTrail
import pt.alinha.core.tenant.CorrelationContext
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.api.TaskApi
import pt.alinha.organization.api.TaskAssignment
import pt.alinha.organization.api.TaskStatus
import pt.alinha.organization.api.TaskReminder
import pt.alinha.organization.api.TaskView
import pt.alinha.organization.events.TaskAssigned
import pt.alinha.organization.events.TaskCancelled
import pt.alinha.organization.events.TaskCompleted
import pt.alinha.organization.events.TaskReminderRequested
import pt.alinha.organization.internal.persistence.TaskEntity
import pt.alinha.organization.internal.persistence.TaskRepository
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

internal const val TASK_ENTITY_TYPE = "task"
internal const val TASK_ASSIGNED = "organization.task-assigned"
internal const val TASK_UNASSIGNED = "organization.task-unassigned"
internal const val TASK_COMPLETED = "organization.task-completed"
internal const val TASK_DUE_DATE_CHANGED = "organization.task-due-date-changed"
internal const val TASK_CANCELLED = "organization.task-cancelled"
internal const val TASK_REMINDED = "organization.task-reminded"

/** At most one reminder a day per task, so the assignee is not flooded with e-mails. */
internal val REMINDER_INTERVAL: Duration = Duration.ofDays(1)

/** No task with that id in the current organization (or, for the assignee's own actions, not theirs). */
class TaskNotFoundException : RuntimeException("Task not found")

/** The task was reminded less than [REMINDER_INTERVAL] ago. */
class TaskRemindedRecentlyException : RuntimeException("Task reminded recently")

/** The task is done: it can no longer be reminded or get a new due date. */
class TaskAlreadyDoneException : RuntimeException("Task already done")

private val TYPE = Regex("^[a-z][a-z0-9-]{0,49}$")
/**
 * A path inside the client area (`assessment/<id>/questions/GV.OC-01-Q1`): no scheme, host or query, and no segment
 * starting with a dot (so no `.` or `..`), so it cannot lead elsewhere. Dots inside a segment are allowed: catalogue
 * ids have them (assessment#4).
 */
private val LINK = Regex("^[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$")
private const val MAX_REFERENCE = 200
private const val MAX_TYPE_LABEL = 60
private const val MAX_TITLE = 200
private const val MAX_LINK = 300
private const val MAX_ASSIGNEE = 255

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
) : TaskApi {

    private val log = LoggerFactory.getLogger(javaClass)

    @Transactional
    override fun assign(assignment: TaskAssignment): TaskView {
        val valid = validated(assignment)
        val now = Instant.now()
        val existing = tasks.findByTypeAndReference(valid.type, valid.reference)
        // Find-then-save is not atomic: two first assignments of the same work would both find nothing, and the second
        // insert would break `task_work_uq` (a 500 where the API promises "assigning again reassigns"). The insert
        // skips a row that is already there (it waits for a concurrent one to commit), and the loser reassigns it.
        val created = existing == null && tasks.insertIfAbsent(
            UUID.randomUUID(), tenants.current().value, valid.type, valid.reference, valid.typeLabel, valid.title,
            valid.link, valid.assigneeId, valid.dueDate, TaskStatus.OPEN, now,
        ) == 1
        val task = existing ?: checkNotNull(tasks.findByTypeAndReference(valid.type, valid.reference)) {
            "The task for ${valid.type} ${valid.reference} was neither inserted nor found"
        }
        val previousAssignee = existing?.assignee ?: task.assignee.takeUnless { created }
        val change = if (created) {
            TaskEntity.Change.ASSIGNMENT
        } else {
            task.reassign(valid.typeLabel, valid.title, valid.link, valid.assigneeId, valid.dueDate, now)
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

    @Transactional
    override fun remind(type: String, reference: String): TaskReminder {
        val task = tasks.findByTypeAndReference(type.trim(), reference.trim())
        if (task == null || task.status == TaskStatus.DONE) return TaskReminder.NO_OPEN_TASK
        return try {
            remind(task.id)
            TaskReminder.SENT
        } catch (_: TaskRemindedRecentlyException) {
            TaskReminder.TOO_SOON
        }
    }

    /** The caller's tasks in the current tenant: open ones first, by due date (none last), then the done ones. */
    @Transactional(readOnly = true)
    fun mine(subject: String): List<TaskView> = tasks.findByAssignee(subject).map { it.toView() }.sortedWith(LIST_ORDER)

    /** One task of the current organization by id, whoever it is assigned to (for who manages the team's tasks). */
    @Transactional(readOnly = true)
    fun find(id: UUID): TaskView? = tasks.findById(id).orElse(null)?.toView()

    /** One task by id, only when it is assigned to [subject]: someone else's is not found. */
    @Transactional(readOnly = true)
    fun findOwn(id: UUID, subject: String): TaskView? = tasks.findByIdAndAssignee(id, subject)?.toView()

    /** Every task of the organization, for the Designated Officer's team page (organization#39), in the same order. */
    @Transactional(readOnly = true)
    fun all(): List<TaskView> = tasks.findAll().map { it.toView() }.sortedWith(LIST_ORDER)

    /** A new due date for an open task; the assignee learns it through `TaskAssigned`, as for any new deadline. */
    @Transactional
    fun changeDueDate(id: UUID, dueDate: LocalDate?): TaskView {
        val task = tasks.findById(id).orElseThrow { TaskNotFoundException() }
        if (task.status == TaskStatus.DONE) throw TaskAlreadyDoneException()
        if (!task.changeDueDate(dueDate)) return task.toView()
        audit.record(
            TASK_DUE_DATE_CHANGED, TASK_ENTITY_TYPE, task.id.toString(),
            mapOf("type" to task.type, "reference" to task.reference, "assignee" to task.assignee, "dueDate" to dueDate?.toString()),
        )
        events.publishEvent(
            TaskAssigned(tenants.current(), correlation.current(), task.id, task.type, task.reference, task.assignee, task.dueDate),
        )
        return task.toView()
    }

    /**
     * Takes the work back from the assignee: the task goes, and the plugin that owns the work hears `TaskCancelled`.
     * A done task stays, as the record of who did the work.
     */
    @Transactional
    fun cancel(id: UUID) {
        val task = tasks.findById(id).orElseThrow { TaskNotFoundException() }
        if (task.status == TaskStatus.DONE) throw TaskAlreadyDoneException()
        tasks.delete(task)
        audit.record(
            TASK_CANCELLED, TASK_ENTITY_TYPE, task.id.toString(),
            mapOf("type" to task.type, "reference" to task.reference, "assignee" to task.assignee),
        )
        events.publishEvent(TaskCancelled(tenants.current(), correlation.current(), task.id, task.type, task.reference, task.assignee))
    }

    /** Asks the assignee about an open task, at most once a day (for the reminder e-mail). */
    @Transactional
    fun remind(id: UUID): TaskView {
        val task = tasks.findById(id).orElseThrow { TaskNotFoundException() }
        if (task.status == TaskStatus.DONE) throw TaskAlreadyDoneException()
        if (!task.remind(Instant.now(), REMINDER_INTERVAL)) throw TaskRemindedRecentlyException()
        audit.record(
            TASK_REMINDED, TASK_ENTITY_TYPE, task.id.toString(),
            mapOf("type" to task.type, "reference" to task.reference, "assignee" to task.assignee),
        )
        events.publishEvent(
            TaskReminderRequested(tenants.current(), correlation.current(), task.id, task.type, task.reference, task.assignee, task.dueDate),
        )
        return task.toView()
    }

    /**
     * The assignee marks their own task as done ("Marcar como feita", organization#40). Someone else's task is not found,
     * so its existence is not given away.
     */
    @Transactional
    fun completeOwn(id: UUID, subject: String): TaskView {
        val task = tasks.findByIdAndAssignee(id, subject) ?: throw TaskNotFoundException()
        if (task.complete(Instant.now())) {
            audit.record(
                TASK_COMPLETED, TASK_ENTITY_TYPE, task.id.toString(),
                mapOf("type" to task.type, "reference" to task.reference, "assignee" to task.assignee),
            )
            events.publishEvent(TaskCompleted(tenants.current(), correlation.current(), task.id, task.type, task.reference, task.assignee))
        }
        return task.toView()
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

/** Open tasks first, by due date (none last), then the done ones, newest first. */
private val LIST_ORDER = compareBy<TaskView> { it.status != TaskStatus.OPEN }
    .thenBy(nullsLast()) { if (it.status == TaskStatus.OPEN) it.dueDate else null }
    .thenByDescending { it.completedAt ?: it.assignedAt }

internal fun TaskEntity.toView() =
    TaskView(id, type, typeLabel, reference, title, link, assignee, dueDate, status, assignedAt, completedAt)
