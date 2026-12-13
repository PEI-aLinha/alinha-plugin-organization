package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestMapping
import pt.alinha.core.access.RequiresPermission
import pt.alinha.core.aigateway.AssistantActionKind
import pt.alinha.core.aigateway.AssistantParamType
import pt.alinha.organization.internal.web.MembersController
import pt.alinha.organization.internal.web.OrganizationController
import pt.alinha.organization.internal.web.ScopeController
import pt.alinha.organization.internal.web.TaskController
import java.lang.reflect.Method

/** The assistant's proposals of this plugin (ADR 0019): the specs must describe the endpoints they call, exactly. */
class OrganizationChatActionsTest {
    private val specs = OrganizationChatActions().actions()
    private val ids = listOf(
        "update-organization-profile", "answer-scope-question", "set-task-due-date", "cancel-task", "remove-member", "revoke-invitation",
    )

    private data class Endpoint(val method: Method, val verb: String, val path: String, val permission: String)

    private val controllers = listOf(
        OrganizationController::class.java, ScopeController::class.java, TaskController::class.java, MembersController::class.java,
    )

    private val endpoints: List<Endpoint> = controllers.flatMap { controller ->
        controller.methods.mapNotNull { method ->
            val required = method.getAnnotation(RequiresPermission::class.java) ?: return@mapNotNull null
            val base = controller.getAnnotation(RequestMapping::class.java).value.single().removePrefix("/api")
            val (verb, path) = listOf(
                method.getAnnotation(GetMapping::class.java)?.let { "GET" to it.value.firstOrNull().orEmpty() },
                method.getAnnotation(PostMapping::class.java)?.let { "POST" to it.value.firstOrNull().orEmpty() },
                method.getAnnotation(PutMapping::class.java)?.let { "PUT" to it.value.firstOrNull().orEmpty() },
                method.getAnnotation(PatchMapping::class.java)?.let { "PATCH" to it.value.firstOrNull().orEmpty() },
                method.getAnnotation(DeleteMapping::class.java)?.let { "DELETE" to it.value.firstOrNull().orEmpty() },
            ).firstNotNullOfOrNull { it } ?: return@mapNotNull null
            Endpoint(method, verb, base + path, "${required.resource}:${required.action}")
        }
    }

    @Test
    fun `the provider offers exactly the six writes, none of them a navigation`() {
        assertThat(specs.map { it.id }).containsExactlyElementsOf(ids)
        assertThat(specs.map { it.kind }).containsOnly(AssistantActionKind.WRITE)
    }

    @Test
    fun `ids follow the core's rule, are unique and do not clash with the catalogue or other providers`() {
        assertThat(specs.map { it.id }).allMatch { Regex("^[a-z][a-z0-9-]{0,63}$").matches(it) }.doesNotHaveDuplicates()
        val others = TaskAssistantActions().actions().map { it.id }
        val catalogue = setOf(
            "open-page", "create-asset", "create-service", "create-risk", "start-assessment", "invite-analyst",
            "mark-notifications-read",
        )
        assertThat(specs.map { it.id }).doesNotContainAnyElementsOf(others + catalogue)
    }

    @Test
    fun `every spec calls an existing endpoint and asks for the permission that endpoint requires`() {
        specs.forEach { spec ->
            val request = spec.request!!
            val endpoint = endpoints.singleOrNull { it.verb == request.method && it.path == request.path }
            assertThat(endpoint).describedAs("an endpoint for ${request.method} ${request.path}").isNotNull
            assertThat("${spec.permission!!.resource}:${spec.permission!!.action}").describedAs(spec.id).isEqualTo(endpoint!!.permission)
        }
    }

    @Test
    fun `path placeholders are required, non-personal params named like the endpoint's path variables`() {
        specs.forEach { spec ->
            val request = spec.request!!
            val placeholders = Regex("\\{([A-Za-z]+)}").findAll(request.path).map { it.groupValues[1] }.toSet()
            val endpoint = endpoints.single { it.verb == request.method && it.path == request.path }
            // The variable's name is the parameter's (not compiled in): what counts is how many the path has.
            val variables = endpoint.method.parameters.count { it.getAnnotation(PathVariable::class.java) != null }
            assertThat(variables).describedAs(spec.id).isEqualTo(placeholders.size)
            placeholders.forEach { name ->
                val param = spec.params.single { it.name == name }
                assertThat(param.required).isTrue()
                assertThat(param.personal).isFalse()
                assertThat(param.entity).describedAs("${spec.id}.$name").isNotNull()
            }
        }
    }

    @Test
    fun `the record params name the right entity types`() {
        fun entityOf(id: String) = specs.single { it.id == id }.params.single { it.entity != null }.entity
        assertThat(entityOf("set-task-due-date")).isEqualTo("team-task")
        assertThat(entityOf("cancel-task")).isEqualTo("team-task")
        assertThat(entityOf("remove-member")).isEqualTo("member")
        assertThat(entityOf("revoke-invitation")).isEqualTo("invitation")
    }

    @Test
    fun `no spec asks for a personal field, the NIF, an e-mail, a phone or an address`() {
        val names = specs.flatMap { spec -> spec.params.map { it.name.lowercase() } }
        assertThat(names).doesNotContain("nif", "email", "phone", "street", "postalcode", "city", "contacts", "name", "domain")
        assertThat(specs.flatMap { it.params }.filter { it.personal }).isEmpty()
    }

    @Test
    fun `the profile and scope params are the flat fields the endpoints read`() {
        val profile = specs.single { it.id == "update-organization-profile" }
        assertThat(profile.params.map { it.name }).containsExactly("sector", "subsector", "services", "employees", "turnover", "cae")
        assertThat(profile.params).noneMatch { it.required }
        val scope = specs.single { it.id == "answer-scope-question" }
        assertThat(scope.params.map { it.name }).containsExactly("question", "answer")
        assertThat(scope.params.single { it.name == "answer" }.values).containsExactly("yes", "no")
        assertThat(scope.params.single { it.name == "question" }.type).isEqualTo(AssistantParamType.ENUM)
    }

    @Test
    fun `due date takes ten characters and the destructive summaries warn the person`() {
        assertThat(specs.single { it.id == "set-task-due-date" }.params.single { it.name == "dueDate" }.maxLength).isEqualTo(10)
        assertThat(specs.single { it.id == "cancel-task" }.summary).contains("avisada", "delegada")
        assertThat(specs.single { it.id == "remove-member" }.summary).contains("perde logo o acesso", "não é possível desfazer")
    }

    @Test
    fun `limits of the core's validation hold, and summaries only use known placeholders`() {
        specs.forEach { spec ->
            assertThat(spec.label).isNotBlank.hasSizeLessThanOrEqualTo(120).matches("[A-ZÁÉÍÓÚÂÊÔÃÕÇ].*")
            assertThat(spec.description.length).isLessThanOrEqualTo(400)
            assertThat(spec.params.size).isLessThanOrEqualTo(12)
            assertThat(spec.params.map { it.name }).doesNotHaveDuplicates()
            spec.params.forEach { param ->
                assertThat(param.description.length).describedAs("${spec.id}.${param.name}").isLessThanOrEqualTo(200)
                assertThat(param.label!!.length).isLessThanOrEqualTo(80)
                assertThat(param.values.size).isLessThanOrEqualTo(30)
                assertThat(param.values).allSatisfy { assertThat(it.length).isLessThanOrEqualTo(60) }
                assertThat(param.valueLabels.keys).isSubsetOf(param.values)
                assertThat(param.valueLabels.values).allSatisfy { assertThat(it.length).isLessThanOrEqualTo(120) }
            }
            spec.summary?.let { summary ->
                assertThat(summary.length).isLessThanOrEqualTo(300)
                val placeholders = Regex("\\{([A-Za-z]+)}").findAll(summary).map { it.groupValues[1] }
                assertThat(placeholders.toList()).isSubsetOf(spec.params.map { it.name })
            }
        }
    }
}
