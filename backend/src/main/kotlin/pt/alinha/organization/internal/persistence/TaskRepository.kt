package pt.alinha.organization.internal.persistence

import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import pt.alinha.organization.api.TaskStatus
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

/** Filtered by the current tenant (TenantOwnedEntity). */
interface TaskRepository : JpaRepository<TaskEntity, UUID> {
    fun findByTypeAndReference(type: String, reference: String): TaskEntity?
    fun findByType(type: String): List<TaskEntity>
    fun findByAssignee(assignee: String): List<TaskEntity>
    fun findByIdAndAssignee(id: UUID, assignee: String): TaskEntity?

    /**
     * Inserts the task unless the tenant already has one for (type, reference) (`task_work_uq`): 1 when inserted,
     * 0 when another transaction got there first. HQL, so it stays inside JPA (docs/tenancy.md); an insert statement
     * does not get the tenant filled in like an entity, so [tenant] is passed explicitly.
     */
    @Modifying
    @Query(
        """
        insert into TaskEntity (id, tenantId, version, type, reference, typeLabel, title, link, assignee, dueDate,
                                status, assignedAt)
        values (:id, :tenant, 0, :type, :reference, :typeLabel, :title, :link, :assignee, :dueDate, :status, :assignedAt)
        on conflict do nothing
        """,
    )
    fun insertIfAbsent(
        @Param("id") id: UUID,
        @Param("tenant") tenant: UUID,
        @Param("type") type: String,
        @Param("reference") reference: String,
        @Param("typeLabel") typeLabel: String,
        @Param("title") title: String,
        @Param("link") link: String?,
        @Param("assignee") assignee: String,
        @Param("dueDate") dueDate: LocalDate?,
        @Param("status") status: TaskStatus,
        @Param("assignedAt") assignedAt: Instant,
    ): Int
}
