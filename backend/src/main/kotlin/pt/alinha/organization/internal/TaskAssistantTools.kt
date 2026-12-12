package pt.alinha.organization.internal

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantActionKind
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantActionSpec
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.aigateway.AssistantParamSpec
import pt.alinha.core.aigateway.AssistantParamType
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantRequestSpec
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.AssistantToolSpec
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.api.TaskStatus
import java.util.UUID

private const val TASK_ID_MAX = 36
private val TASK_MANAGE = AssistantPermissionSpec("task", "manage")

private fun AssistantCaller.can(permission: AssistantPermissionSpec) = can(permission.resource, permission.action)

/**
 * One task (ADR 0023): its title, kind, state and due date, as the task lists show it. Whoever holds `task:read` reads
 * their own tasks (as `/tasks/mine`); whoever also holds `task:manage` (the Designated Officer) reads any task of the
 * organization, as the team page does. Never who it is assigned to, nor its link. An open task is also named as a record
 * the assistant's actions may take: `task` for the caller's own, `team-task` for the manager's view.
 */
@Component
class GetTaskTool(private val tasks: TaskService, private val tenants: TenantContext) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "get_task",
        label = "Uma tarefa",
        description = "One task of this organization: title, kind, state and due date. Only the signed-in person's own " +
            "task, unless they manage the team's tasks. Take the id from list_my_tasks or list_team_tasks. Never " +
            "says who it is assigned to.",
        permission = TASK_READ,
        params = listOf(
            AssistantParamSpec("taskId", AssistantParamType.STRING, required = true, maxLength = TASK_ID_MAX, description = "Id of the task."),
        ),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(TASK_READ) || !isCurrentTenant(tenants, caller)) return null
        val subject = caller.subject ?: return null
        val id = runCatching { UUID.fromString(args["taskId"] as String) }.getOrNull() ?: return null
        val manager = caller.can(TASK_MANAGE)
        val task = (if (manager) tasks.find(id) else tasks.findOwn(id, subject)) ?: return null
        val entities = if (task.status != TaskStatus.OPEN) {
            emptyList()
        } else {
            listOfNotNull(
                taskEntity(OWN_TASK_ENTITY, task).takeIf { task.assigneeId == subject },
                taskEntity(TEAM_TASK_ENTITY, task).takeIf { manager },
            )
        }
        return AssistantToolResult(listOf(taskFact(task, today())), entities)
    }
}

/**
 * The organization's open tasks (ADR 0023), as the team page lists them (`task:manage`, the Designated Officer): title,
 * kind and due date, never who they are assigned to. They are the records `remind-task` may name (`team-task`).
 */
@Component
class ListTeamTasksTool(private val tasks: TaskService, private val tenants: TenantContext) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "list_team_tasks",
        label = "Tarefas da equipa",
        description = "Lists the open tasks of the whole organization, by due date, with their kind and due date. For " +
            "who manages the team's tasks. Never says who a task is assigned to.",
        permission = TASK_MANAGE,
        params = listOf(
            AssistantParamSpec(
                "limit", AssistantParamType.INTEGER,
                description = "How many tasks to return; $MAX_TASKS when absent.", minimum = 1, maximum = MAX_TASKS,
            ),
        ),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(TASK_MANAGE) || !isCurrentTenant(tenants, caller)) return null
        val open = tasks.all().filter { it.status == TaskStatus.OPEN }
        if (open.isEmpty()) return null
        val shown = open.take(args["limit"] as Int? ?: MAX_TASKS)
        val today = today()
        return AssistantToolResult(
            listOf(AssistantFact("Tarefas em aberto", open.size.toString())) + shown.map { taskFact(it, today) },
            shown.map { taskEntity(TEAM_TASK_ENTITY, it) },
        )
    }
}

/**
 * What the assistant may propose on tasks (ADR 0019, 0023): mark one of the caller's own tasks as done, and remind the
 * assignee of a team task. Each is the task endpoint's own operation with its permission, confirmed on a card and run
 * with the person's session: `complete` only works for the assignee, `remind` for who manages tasks, at most once a
 * day. The task is a record a tool showed in the same question, so the model never chooses which one: `task` (the
 * caller's own list) for the first, `team-task` (the team list) for the second. Nothing here creates, cancels or moves a task.
 */
@Component
class TaskAssistantActions : AssistantActionProvider {
    override fun actions() = listOf(
        AssistantActionSpec(
            id = "complete-task",
            kind = AssistantActionKind.WRITE,
            label = "Marcar uma tarefa como feita",
            description = "Marks one of the signed-in person's own open tasks as done, when they say it is finished. " +
                "Look the task up with list_my_tasks or get_task first.",
            permission = AssistantPermissionSpec("task", "read"),
            request = AssistantRequestSpec("POST", "/organization/tasks/{taskId}/complete"),
            params = listOf(taskParam(OWN_TASK_ENTITY, "Id of the person's own open task. Look it up with list_my_tasks or get_task first.")),
            summary = "Marcar a tarefa «{taskId}» como feita.",
        ),
        AssistantActionSpec(
            id = "remind-task",
            kind = AssistantActionKind.WRITE,
            label = "Lembrar uma tarefa",
            description = "Sends a reminder e-mail to whoever an open task of the organization is assigned to, at most once " +
                "a day. For who manages the team's tasks. Look the task up with list_team_tasks or get_task first.",
            permission = AssistantPermissionSpec("task", "manage"),
            request = AssistantRequestSpec("POST", "/organization/tasks/{taskId}/remind"),
            params = listOf(taskParam(TEAM_TASK_ENTITY, "Id of an open task of the team. Look it up with list_team_tasks or get_task first.")),
            summary = "Enviar um lembrete sobre a tarefa «{taskId}».",
        ),
    )

    private fun taskParam(entity: String, description: String) = AssistantParamSpec(
        "taskId", AssistantParamType.STRING, required = true, label = "Tarefa", maxLength = TASK_ID_MAX,
        entity = entity, description = description,
    )
}
