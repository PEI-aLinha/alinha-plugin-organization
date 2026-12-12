package pt.alinha.organization.api

import java.time.Instant
import java.time.LocalDate
import java.util.UUID

/**
 * Tasks of the current tenant's members (organization#7, FR06, FR18): another plugin gives a piece of its own work
 * (an assessment question, an asset to register, an evidence source to connect) to a member, and closes the task
 * when that work is done. Each call joins the caller's transaction and is recorded in the audit trail there; the
 * caller checks its own permission before calling.
 *
 * A piece of work is identified by [TaskAssignment.type] and [TaskAssignment.reference] (surrounding spaces ignored in both)
 * and has at most one task. `TaskAssigned` (in `events`) is published when the work is given to someone (new, another
 * assignee or reopened) or its due date changes, `TaskCompleted` when it is done.
 *
 * The assignee is not checked here: the caller must give the work to a member of the current tenant who can read
 * their tasks (Designated Officer or analyst, permission `task:read`), e.g. one it chose from the tenant's members.
 * A consultant or an unknown `sub` would be accepted and notified, but could never see the task.
 *
 * Concurrency: two first assignments of the same work at once make the second caller's transaction fail on the
 * one-task-per-work constraint, and two changes to the same task at once fail on its version. Nothing is half-saved;
 * the caller's transaction rolls back and it may retry (an action on one piece of work rarely runs twice at once).
 */
interface TaskApi {
    /**
     * Gives the work to [TaskAssignment.assigneeId]. If it already has a task, the task is updated and reopened if it
     * was done (published as `TaskAssigned`, like a new assignee). A new due date alone also publishes `TaskAssigned`,
     * so the assignee learns the new deadline; a new title, type label or link alone is audited but publishes nothing.
     * The same assignment again on an open task changes nothing.
     *
     * @throws IllegalArgumentException when a field is blank, too long or [TaskAssignment.type] is not kebab-case.
     */
    fun assign(assignment: TaskAssignment): TaskView

    /** Removes the work's task, done or not. Nothing happens when it has none. */
    fun unassign(type: String, reference: String)

    /** Marks the work's task as done. Nothing happens when it has none or it is already done. */
    fun complete(type: String, reference: String)

    /** The tenant's tasks for [type] (e.g. to show who has each question). */
    fun tasks(type: String): List<TaskView>

    /**
     * Asks the assignee of the work's task about it: audited, and `TaskReminderRequested` is published for the
     * reminder notices. At most one a day per task; the caller checks its own permission. Never throws for a work
     * without an open task or reminded today: see [TaskReminder].
     */
    fun remind(type: String, reference: String): TaskReminder
}

/** What [TaskApi.remind] did. */
enum class TaskReminder { SENT, TOO_SOON, NO_OPEN_TASK }

data class TaskAssignment(
    /** Kind of work, kebab-case, prefixed with the owning plugin (e.g. `assessment-question`). */
    val type: String,
    /**
     * What this kind of work is called, in European Portuguese, shown above the title (e.g. `Pergunta da avaliação`).
     * The owning plugin names its own types, so the task list needs no list of them.
     */
    val typeLabel: String,
    /**
     * The work's id in the owning plugin, in a format the owning plugin defines and documents, e.g.
     * `<assessmentId>/<questionId>` for `assessment-question` (assessment plugin README, "Delegated questions").
     */
    val reference: String,
    /** What to do, in European Portuguese, shown in the assignee's task list. */
    val title: String,
    /** The assignee's token `sub` (as `TaskAssigned.assigneeId`): a member of the current tenant with `task:read`. */
    val assigneeId: String,
    val dueDate: LocalDate? = null,
    /** Where the work is done, relative to the client area, e.g. `assessment/<id>`; null when there is no page. */
    val link: String? = null,
)

enum class TaskStatus { OPEN, DONE }

data class TaskView(
    val id: UUID,
    val type: String,
    val typeLabel: String,
    val reference: String,
    val title: String,
    val link: String?,
    val assigneeId: String,
    val dueDate: LocalDate?,
    val status: TaskStatus,
    val assignedAt: Instant,
    val completedAt: Instant?,
)
