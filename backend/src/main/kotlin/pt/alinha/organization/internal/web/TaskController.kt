package pt.alinha.organization.internal.web

import com.fasterxml.jackson.annotation.JsonProperty
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.organization.api.TaskView
import pt.alinha.organization.internal.TaskService
import java.security.Principal
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

/** A task as `GET /tasks/mine` returns it: like [TaskView], with the status in the contract's lowercase form. */
data class TaskResponse(
    val id: UUID,
    val type: String,
    val typeLabel: String,
    val reference: String,
    val title: String,
    val link: String?,
    val assigneeId: String,
    val dueDate: LocalDate?,
    /** `open` or `done`. */
    val status: String,
    val assignedAt: Instant,
    val completedAt: Instant?,
)

private fun TaskView.toResponse() =
    TaskResponse(id, type, typeLabel, reference, title, link, assigneeId, dueDate, status.name.lowercase(), assignedAt, completedAt)

/**
 * `PATCH /tasks/{taskId}`: the new due date, or null to remove it. The key is required, so a body without it (`{}`)
 * is refused instead of silently removing the due date.
 */
data class TaskUpdate(@param:JsonProperty(required = true) val dueDate: LocalDate?)

/**
 * The caller's own tasks in the current organization (organization#7): only the caller's, a member never sees
 * another member's tasks there. The Designated Officer also manages every task from the team page (organization#39):
 * list, new due date, cancel and remind (`task:manage`). Tasks are created by other plugins through TaskApi.
 */
@RestController
@RequestMapping("/api/organization/tasks")
class TaskController(private val tasks: TaskService) {

    // The principal's name is the token's `sub` (JwtAuthenticationToken), the id tasks are assigned to.
    @RequiresPermission("task", "read")
    @GetMapping("/mine")
    fun mine(principal: Principal, @RequestParam(required = false) page: Int?, @RequestParam(required = false) pageSize: Int?): Any =
        tasks.mine(principal.name).map { it.toResponse() }.pagedOrAll(page, pageSize)

    /** "Marcar como feita": only the assignee, on their own task. */
    @RequiresPermission("task", "read")
    @PostMapping("/{taskId}/complete")
    fun complete(@PathVariable taskId: UUID, principal: Principal): TaskResponse = tasks.completeOwn(taskId, principal.name).toResponse()

    @RequiresPermission("task", "manage")
    @GetMapping
    fun all(@RequestParam(required = false) page: Int?, @RequestParam(required = false) pageSize: Int?): Any =
        tasks.all().map { it.toResponse() }.pagedOrAll(page, pageSize)

    @RequiresPermission("task", "manage")
    @PatchMapping("/{taskId}")
    fun update(@PathVariable taskId: UUID, @RequestBody body: TaskUpdate): TaskResponse = tasks.changeDueDate(taskId, body.dueDate).toResponse()

    @RequiresPermission("task", "manage")
    @DeleteMapping("/{taskId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    fun cancel(@PathVariable taskId: UUID) = tasks.cancel(taskId)

    @RequiresPermission("task", "manage")
    @PostMapping("/{taskId}/remind")
    fun remind(@PathVariable taskId: UUID): TaskResponse = tasks.remind(taskId).toResponse()
}
