package pt.alinha.organization.internal

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantEntity
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.aigateway.AssistantParamSpec
import pt.alinha.core.aigateway.AssistantParamType
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.AssistantToolSpec
import pt.alinha.core.compliance.ApplicabilityRules
import pt.alinha.core.compliance.Nis2Classification
import pt.alinha.core.compliance.SizeData
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.api.TaskStatus
import pt.alinha.organization.api.TaskView
import pt.alinha.organization.internal.domain.Sectors
import pt.alinha.organization.internal.persistence.OrganizationProfileRepository
import java.time.LocalDate
import java.time.ZoneId

internal const val MAX_TASKS = 20
private const val MAX_EXPLANATION = 200
private const val MAX_ENTITY_LABEL = 80
/** The record a task of the caller's own list is for the assistant's actions (complete-task). */
internal const val OWN_TASK_ENTITY = "task"
/** The record a task of the organization's team list is (remind-task), whoever it is assigned to. */
internal const val TEAM_TASK_ENTITY = "team-task"
private val LISBON: ZoneId = ZoneId.of("Europe/Lisbon")

private val ORGANIZATION_READ = AssistantPermissionSpec("organization", "read")
internal val TASK_READ = AssistantPermissionSpec("task", "read")

private fun AssistantCaller.can(permission: AssistantPermissionSpec) = can(permission.resource, permission.action)

/** The caller's organization is the request's: a caller for another one gets nothing, never this one's data. */
internal fun isCurrentTenant(tenants: TenantContext, caller: AssistantCaller) =
    runCatching { tenants.current() }.getOrNull() == caller.tenant

private fun yesNo(value: Boolean) = if (value) "sim" else "não"

private val NIS2_BY_VALUE = Nis2Classification.entries.associateBy { it.apiValue() }
private val APPLIES = mapOf("yes" to "aplica-se", "review" to "a confirmar com o consultor", "no" to "não se aplica")

/**
 * The regulatory scope (ADR 0023), as `GET /api/organization/scope` shows it to whoever reads the organization
 * (`organization:read`): the NIS2 classification (the CNCS's when registered, else the indicative one), size, sector, the
 * entity types and the rules' conclusion per framework. Never the contacts, the NIF or the CNCS act's reference.
 */
@Component
class GetRegulatoryScopeTool(
    private val profiles: OrganizationProfileRepository,
    private val scope: ScopeService,
    private val rules: ApplicabilityRules,
    private val tenants: TenantContext,
) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "get_regulatory_scope",
        label = "Âmbito regulatório",
        description = "The organization's regulatory scope: NIS2 classification (official from the CNCS or indicative), " +
            "size, sector, NIS2 entity types, and which frameworks (NIS2/QNRCS, GDPR, AI Act) apply to it and why.",
        permission = ORGANIZATION_READ,
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(ORGANIZATION_READ) || !isCurrentTenant(tenants, caller)) return null
        // Not ScopeService.scope() first: its exception would mark the tool's transaction as rollback-only.
        val profile = profiles.findFirstBy() ?: return null
        val sector = Sectors.byId(profile.sector)
        val size = rules.companySize(SizeData(profile.employees, profile.turnover))
        val facts = listOfNotNull(
            AssistantFact("Dimensão", OrganizationAssistantContext.SIZE_LABELS.getValue(size)),
            sector?.let { AssistantFact("Setor", it.label) },
            sector?.subsectors?.get(profile.subsector)?.let { AssistantFact("Subsetor", it) },
        ) + scopeFacts(scope.scope())
        return AssistantToolResult(facts)
    }

    private fun scopeFacts(view: ScopeView): List<AssistantFact> {
        val answers = view.answers
        val result = view.result
        if (answers == null || result == null) {
            return listOf(AssistantFact("Âmbito", "as perguntas de âmbito ainda não foram respondidas"))
        }
        val nis2 = view.nis2
        val classification = nis2?.classification?.let(NIS2_BY_VALUE::get)?.let(OrganizationAssistantContext.NIS2_LABELS::get)
        val origin = if (nis2?.official == true) "oficial, do CNCS" else "indicativa"
        val qualification = view.qualification
            ?.let { "registada, com data de ${it.actDate}" }
            ?: if (result.cncsMayQualify) "ainda não registada; o CNCS pode qualificar a organização" else "não registada"
        val types = answers.nis2.entityTypes.map { it.label }.sorted().joinToString().ifEmpty { "nenhum" }
        return listOfNotNull(
            classification?.let { AssistantFact("Classificação NIS2", "$classification ($origin)") },
            AssistantFact("Qualificação oficial do CNCS", qualification),
            AssistantFact("Tipos de entidade NIS2", types),
            AssistantFact(
                "Respostas de âmbito",
                "organismo público: ${yesNo(answers.publicBody)}; entidade crítica: ${yesNo(answers.nis2.criticalEntity)}; " +
                    "impacto significativo: ${yesNo(answers.nis2.significantImpact)}; " +
                    "ensino superior: ${yesNo(answers.nis2.higherEducation)}",
            ),
        ) + result.frameworks.map { framework ->
            val why = framework.findings.firstOrNull()?.explanation?.take(MAX_EXPLANATION)
            val label = OrganizationAssistantContext.FRAMEWORK_LABELS[framework.framework] ?: framework.framework
            AssistantFact(label, listOfNotNull(APPLIES[framework.applies] ?: framework.applies, why).joinToString(". "))
        }
    }
}

/**
 * The caller's own tasks (ADR 0023), as `GET /api/organization/tasks/mine` lists them (`task:read`): only those assigned
 * to the caller (their token's `sub`) in this organization, open ones first by due date. Never another member's tasks, who
 * they are assigned to, nor the team page's list (`task:manage`).
 */
@Component
class ListMyTasksTool(private val tasks: TaskService, private val tenants: TenantContext) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "list_my_tasks",
        label = "As minhas tarefas",
        description = "Lists the signed-in person's own tasks in this organization, open ones first by due date, with " +
            "their kind, state and due date. Never other people's tasks.",
        permission = TASK_READ,
        params = listOf(
            AssistantParamSpec("status", AssistantParamType.ENUM, description = "Only tasks in this state.", values = listOf("open", "done")),
            AssistantParamSpec(
                "limit", AssistantParamType.INTEGER,
                description = "How many tasks to return; $MAX_TASKS when absent.", minimum = 1, maximum = MAX_TASKS,
            ),
        ),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(TASK_READ) || !isCurrentTenant(tenants, caller)) return null
        val subject = caller.subject ?: return null
        val status = (args["status"] as String?)?.let { TaskStatus.valueOf(it.uppercase()) }
        val found = tasks.mine(subject).filter { status == null || it.status == status }
        if (found.isEmpty()) return null
        val today = LocalDate.now(LISBON)
        val shown = found.take(args["limit"] as Int? ?: MAX_TASKS)
        return AssistantToolResult(
            listOf(AssistantFact("Tarefas encontradas", found.size.toString())) + shown.map { taskFact(it, today) },
            // Records the actions may name (complete-task): only open ones, which are the ones to act on.
            shown.filter { it.status == TaskStatus.OPEN }.map { taskEntity(OWN_TASK_ENTITY, it) },
        )
    }
}

/** A task as the assistant states it: its title, kind, state and due date. Never who it is assigned to, nor its link. */
internal fun taskFact(task: TaskView, today: LocalDate): AssistantFact {
    val state = if (task.status == TaskStatus.DONE) "feita" else "aberta"
    val due = task.dueDate
    val deadline = when {
        due == null -> "sem prazo"
        task.status == TaskStatus.OPEN && due.isBefore(today) -> "prazo: $due (em atraso)"
        else -> "prazo: $due"
    }
    return AssistantFact(task.title, "tipo: ${task.typeLabel}; estado: $state; $deadline; id=${task.id}")
}

internal fun taskEntity(type: String, task: TaskView) = AssistantEntity(type, task.id.toString(), task.title.take(MAX_ENTITY_LABEL))

internal fun today(): LocalDate = LocalDate.now(LISBON)
