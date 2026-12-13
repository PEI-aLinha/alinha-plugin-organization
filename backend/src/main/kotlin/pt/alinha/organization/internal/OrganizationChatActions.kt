package pt.alinha.organization.internal

import org.springframework.stereotype.Component
import pt.alinha.core.aigateway.AssistantActionKind
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantActionSpec
import pt.alinha.core.aigateway.AssistantParamSpec
import pt.alinha.core.aigateway.AssistantParamType
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantRequestSpec
import pt.alinha.organization.internal.domain.MaxLength
import pt.alinha.organization.internal.domain.ScopeQuestion
import pt.alinha.organization.internal.domain.Sectors

internal const val MEMBER_ENTITY = "member"
internal const val INVITATION_ENTITY = "invitation"
private const val ID_MAX = 64
private const val DATE_LENGTH = 10
private const val MAX_EMPLOYEES = 10_000_000
private val ORGANIZATION_EDIT = AssistantPermissionSpec("organization", "edit")
private val MEMBER_MANAGE_PERMISSION = AssistantPermissionSpec("member", "manage")

/**
 * What the assistant may propose in this plugin beyond the tasks (ADR 0019, 0023): the simple descriptive data of the
 * organization, one scope answer, a task's due date or cancellation, and the team (remove an analyst, revoke an
 * invitation). Each is the endpoint's own operation with its own permission, confirmed on a card and run with the
 * person's session. Never the NIF, e-mail, phones, address or contacts (personal: the page's form), never the official
 * CNCS qualification, and never an invitation (that needs an e-mail: the core's `invite-analyst`).
 */
@Component
class OrganizationChatActions : AssistantActionProvider {
    override fun actions() = listOf(
        AssistantActionSpec(
            id = "update-organization-profile",
            kind = AssistantActionKind.WRITE,
            label = "Atualizar os dados da organização",
            description = "Changes the organization's descriptive data the person gave: sector, subsector, services, number of " +
                "employees, annual turnover in whole euros, CAE. Send only what changes. Never NIF, e-mail, phone or address.",
            permission = ORGANIZATION_EDIT,
            request = AssistantRequestSpec("PATCH", "/organization/profile"),
            params = listOf(
                AssistantParamSpec(
                    "sector", AssistantParamType.ENUM, label = "Setor", description = "Sector of activity.",
                    values = Sectors.all.map { it.id }, valueLabels = Sectors.all.associate { it.id to it.label },
                ),
                AssistantParamSpec("subsector", AssistantParamType.STRING, label = "Subsetor", maxLength = SUBSECTOR_MAX, description = "Subsector id of the sector, when it has any."),
                AssistantParamSpec("services", AssistantParamType.STRING, label = "Serviços", maxLength = MaxLength.SERVICES, description = "What the organization does, in a few sentences."),
                AssistantParamSpec("employees", AssistantParamType.INTEGER, label = "Trabalhadores", minimum = 1, maximum = MAX_EMPLOYEES, description = "Number of people working in the organization."),
                AssistantParamSpec("turnover", AssistantParamType.INTEGER, label = "Volume de negócios (€)", minimum = 0, maximum = Int.MAX_VALUE, description = "Annual turnover in whole euros."),
                AssistantParamSpec("cae", AssistantParamType.STRING, label = "CAE", maxLength = CAE_MAX, description = "Main CAE code, digits only."),
            ),
        ),
        AssistantActionSpec(
            id = "answer-scope-question",
            kind = AssistantActionKind.WRITE,
            label = "Responder a uma pergunta de âmbito",
            description = "Answers one yes-or-no question of the regulatory scope (does the organization process personal " +
                "data, use AI systems, ...), keeping every other answer. Only when the person states the answer.",
            permission = ORGANIZATION_EDIT,
            request = AssistantRequestSpec("PATCH", "/organization/scope/answers"),
            params = listOf(
                AssistantParamSpec(
                    "question", AssistantParamType.ENUM, required = true, label = "Pergunta", description = "Which scope question.",
                    values = ScopeQuestion.entries.map { it.name }, valueLabels = ScopeQuestion.entries.associate { it.name to it.label },
                ),
                AssistantParamSpec(
                    "answer", AssistantParamType.ENUM, required = true, label = "Resposta", description = "The person's answer.",
                    values = listOf("yes", "no"), valueLabels = mapOf("yes" to "Sim", "no" to "Não"),
                ),
            ),
            summary = "Responder «{question}»: {answer}.",
        ),
        AssistantActionSpec(
            id = "set-task-due-date",
            kind = AssistantActionKind.WRITE,
            label = "Mudar o prazo de uma tarefa",
            description = "Sets the due date of an open task of the organization, as yyyy-MM-dd. For who manages the team's " +
                "tasks. Look the task up with list_team_tasks or get_task first.",
            permission = AssistantPermissionSpec("task", "manage"),
            request = AssistantRequestSpec("PATCH", "/organization/tasks/{taskId}"),
            params = listOf(
                taskParam("Id of an open task of the team. Look it up with list_team_tasks or get_task first."),
                AssistantParamSpec("dueDate", AssistantParamType.STRING, required = true, label = "Novo prazo", maxLength = DATE_LENGTH, description = "New due date, yyyy-MM-dd."),
            ),
            summary = "Mudar o prazo da tarefa «{taskId}» para {dueDate}.",
        ),
        AssistantActionSpec(
            id = "cancel-task",
            kind = AssistantActionKind.WRITE,
            label = "Cancelar uma tarefa",
            description = "Destructive: cancels an open task of the organization. For who manages the team's tasks. Look the task up with " +
                "list_team_tasks or get_task first.",
            permission = AssistantPermissionSpec("task", "manage"),
            request = AssistantRequestSpec("DELETE", "/organization/tasks/{taskId}"),
            params = listOf(taskParam("Id of an open task of the team. Look it up with list_team_tasks or get_task first.")),
            summary = "Cancelar a tarefa «{taskId}». A área que a criou é avisada e, se for uma pergunta delegada, " +
                "ela volta para si.",
        ),
        AssistantActionSpec(
            id = "remove-member",
            kind = AssistantActionKind.WRITE,
            label = "Remover um membro da equipa",
            description = "Destructive and irreversible: removes an analyst from the organization's team. For the Designated Officer. Look the member up " +
                "with list_members first. Only when the person asks to remove that member.",
            permission = MEMBER_MANAGE_PERMISSION,
            request = AssistantRequestSpec("DELETE", "/organization/members/{memberId}"),
            params = listOf(
                AssistantParamSpec(
                    "memberId", AssistantParamType.STRING, required = true, label = "Membro", maxLength = ID_MAX, entity = MEMBER_ENTITY,
                    description = "Id of the analyst. Look it up with list_members first.",
                ),
            ),
            summary = "Remover «{memberId}» da equipa. Esta pessoa perde logo o acesso à organização e não é possível " +
                "desfazer; para voltar, terá de ser convidada outra vez.",
        ),
        AssistantActionSpec(
            id = "revoke-invitation",
            kind = AssistantActionKind.WRITE,
            label = "Cancelar um convite",
            description = "Revokes a pending invitation to join the team. For the Designated Officer. Look the invitation up " +
                "with list_invitations first.",
            permission = MEMBER_MANAGE_PERMISSION,
            request = AssistantRequestSpec("DELETE", "/organization/invitations/{invitationId}"),
            params = listOf(
                AssistantParamSpec(
                    "invitationId", AssistantParamType.STRING, required = true, label = "Convite", maxLength = ID_MAX, entity = INVITATION_ENTITY,
                    description = "Id of the pending invitation. Look it up with list_invitations first.",
                ),
            ),
            summary = "Cancelar o convite «{invitationId}». A ligação enviada deixa de funcionar.",
        ),
    )

    private fun taskParam(description: String) = AssistantParamSpec(
        "taskId", AssistantParamType.STRING, required = true, label = "Tarefa", maxLength = 36,
        entity = TEAM_TASK_ENTITY, description = description,
    )

    private companion object {
        const val SUBSECTOR_MAX = 60
        const val CAE_MAX = 20
    }
}
