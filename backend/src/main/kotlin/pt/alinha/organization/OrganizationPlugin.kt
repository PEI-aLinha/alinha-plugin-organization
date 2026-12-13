package pt.alinha.organization

import org.springframework.stereotype.Component
import pt.alinha.pluginapi.AlinhaPlugin
import pt.alinha.pluginapi.NavArea
import pt.alinha.pluginapi.NavEntry
import pt.alinha.pluginapi.PluginKind
import pt.alinha.pluginapi.PluginManifest

/** Registers the plugin in the core's Module Registry. Keep in sync with plugin.yaml. */
@Component
class OrganizationPlugin : AlinhaPlugin {
    override val manifest = PluginManifest(
        id = "organization",
        name = "Organization",
        kind = PluginKind.FEATURE,
        version = "0.1.0",
        publishes = setOf(
            "OrganizationRegistered", "ConsultantAssigned", "TaskAssigned", "TaskCompleted", "TaskCancelled", "TaskReminderRequested",
        ),
        // Its own event: the consultant assignment runs after the registration commits (organization#5).
        consumes = setOf("OrganizationRegistered", "EvidenceCollected"),
        permissions = setOf(REGISTER, READ, SUMMARY, EDIT, TASKS, TASK_MANAGE, MEMBER_READ, MEMBER_MANAGE, INVITATION_ACCEPT),
        rolePermissions = mapOf(
            // A new account (ADR 0004) may only register its organization or join one it was invited to (ADR 0007).
            "registrant" to setOf(REGISTER, INVITATION_ACCEPT),
            // Only the Designated Officer sees and manages the team (organization#6, FR05).
            // ...and every task of the organization: new due date, cancel, remind (organization#39).
            "responsible" to setOf(READ, SUMMARY, EDIT, TASKS, TASK_MANAGE, MEMBER_READ, MEMBER_MANAGE),
            "consultant" to setOf(READ, SUMMARY, EDIT),
            // Their own tasks (organization#7); other plugins give them work through TaskApi. Not the profile or the
            // scope: an analyst sees only the tasks assigned to them (PRODUCT.md, alinha#223), and the name only
            // for the session's header.
            "analyst" to setOf(SUMMARY, TASKS),
        ),
        nav = listOf(
            // The same permission as the page (frontend `MANAGE`), so the menu never offers a page that refuses.
            NavEntry("Âmbito regulatório", "organization/scope", NavArea.CLIENT, resource = "organization", action = "edit", order = 20),
            NavEntry("As minhas tarefas", "tasks", NavArea.CLIENT, resource = "task", order = 15),
            NavEntry("Equipa", "team", NavArea.CLIENT, resource = "member", order = 75),
            NavEntry("Definições", "organization", NavArea.CLIENT, resource = "organization", action = "edit", order = 80),
        ),
    )

    companion object {
        const val REGISTER = "organization:register"
        const val READ = "organization:read"
        /** The organization's id and name only, e.g. for the session's header (`GET /summary`). */
        const val SUMMARY = "organization-summary:read"
        const val EDIT = "organization:edit"
        /** The caller's own tasks ("As minhas tarefas"). */
        const val TASKS = "task:read"
        /** Every task of the organization, from the team page (organization#39). */
        const val TASK_MANAGE = "task:manage"
        const val MEMBER_READ = "member:read"
        const val MEMBER_MANAGE = "member:manage"
        const val INVITATION_ACCEPT = "invitation:accept"
    }
}
