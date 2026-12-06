package pt.alinha.organization.internal.persistence

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.Id
import jakarta.persistence.Table
import jakarta.persistence.Version
import pt.alinha.core.tenant.TenantOwnedEntity
import pt.alinha.organization.api.TaskStatus
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

/** A piece of another plugin's work given to a member of the organization (organization#7). */
@Entity
@Table(schema = "organization", name = "task")
class TaskEntity(
    @Id val id: UUID,
    @Column(nullable = false, updatable = false) val type: String,
    @Column(nullable = false, updatable = false) val reference: String,
    typeLabel: String,
    title: String,
    link: String?,
    assignee: String,
    dueDate: LocalDate?,
    assignedAt: Instant,
) : TenantOwnedEntity() {

    @Version
    var version: Long = 0
        protected set

    @Column(name = "type_label", nullable = false)
    var typeLabel: String = typeLabel
        protected set
    var title: String = title
        protected set
    var link: String? = link
        protected set
    var assignee: String = assignee
        protected set
    @Column(name = "due_date")
    var dueDate: LocalDate? = dueDate
        protected set
    @Enumerated(EnumType.STRING)
    var status: TaskStatus = TaskStatus.OPEN
        protected set
    @Column(name = "assigned_at", nullable = false)
    var assignedAt: Instant = assignedAt
        protected set
    @Column(name = "completed_at")
    var completedAt: Instant? = null
        protected set
    @Column(name = "reminded_at")
    var remindedAt: Instant? = null
        protected set

    /** What [reassign] changed, the most important first. */
    enum class Change { NONE, DETAILS, DUE_DATE, ASSIGNMENT }

    /**
     * Gives the work to [assignee] again, reopening it if it was done. [Change.ASSIGNMENT] when the assignee changed
     * or the task was reopened (the assignee has new work); [Change.DUE_DATE] when the due date changed;
     * [Change.DETAILS] when only the title, type label or link did.
     */
    fun reassign(typeLabel: String, title: String, link: String?, assignee: String, dueDate: LocalDate?, at: Instant): Change {
        val assignment = this.assignee != assignee || status != TaskStatus.OPEN
        val dueDateChanged = this.dueDate != dueDate
        val details = this.typeLabel != typeLabel || this.title != title || this.link != link
        if (assignment) assignedAt = at
        this.typeLabel = typeLabel
        this.title = title
        this.link = link
        this.assignee = assignee
        this.dueDate = dueDate
        status = TaskStatus.OPEN
        completedAt = null
        return when {
            assignment -> Change.ASSIGNMENT
            dueDateChanged -> Change.DUE_DATE
            details -> Change.DETAILS
            else -> Change.NONE
        }
    }

    /** A new due date only; returns false when it is the same. */
    fun changeDueDate(dueDate: LocalDate?): Boolean {
        if (this.dueDate == dueDate) return false
        this.dueDate = dueDate
        return true
    }

    /** Records a reminder at [at]; false when the last one was less than [minInterval] ago. */
    fun remind(at: Instant, minInterval: Duration): Boolean {
        val last = remindedAt
        if (last != null && last.plus(minInterval).isAfter(at)) return false
        remindedAt = at
        return true
    }

    /** Returns false when it was already done. */
    fun complete(at: Instant): Boolean {
        if (status == TaskStatus.DONE) return false
        status = TaskStatus.DONE
        completedAt = at
        return true
    }
}
