import { definePlugin } from '@alinha/plugin-sdk'
import { Building2, ListTodo, Users } from 'lucide-react'
import { OrganizationPage } from './pages/OrganizationPage'
import { RegistrationWizard } from './registration/RegistrationWizard'
import { ScopePage } from './scope/ScopePage'
import { TasksPage } from './tasks/TasksPage'
import { AcceptInvitationPage } from './team/AcceptInvitationPage'
import { TeamPage } from './team/TeamPage'

/**
 * The plugin's frontend entry point. The shell reads this object and mounts
 * the routes and the menu — nothing to register by hand in the shell.
 *   area 'client'     → /org/:org/<path>
 *   area 'consultant' → /portfolio/:org/<path>
 *   area 'onboarding' → /onboarding/<path> (a new account registering its organization, ADR 0004)
 * User-visible text (title, label) is in European Portuguese, plain language
 * (UI requirement in the technical report). Paths are in English.
 */
export default definePlugin({
  id: 'organization',
  name: 'Organization',
  routes: {
    onboarding: [
      { path: 'organization', handle: { title: 'Registo da organização' }, Component: RegistrationWizard },
      { path: 'invitation', handle: { title: 'Convite' }, Component: AcceptInvitationPage },
    ],
    client: [
      { path: 'organization', handle: { title: 'Organização', resource: 'organization', action: 'edit' }, Component: OrganizationPage },
      { path: 'organization/scope', handle: { title: 'Âmbito regulatório', resource: 'organization', action: 'edit' }, Component: ScopePage },
      { path: 'tasks', handle: { title: 'As minhas tarefas', resource: 'task' }, Component: TasksPage },
      { path: 'team', handle: { title: 'Equipa', resource: 'member' }, Component: TeamPage },
    ],
  },
  nav: [
    // `organization:edit` is held by the Designated Officer, not by the analyst (alinha#209).
    { label: 'Organização', path: 'organization', area: 'client', icon: Building2, resource: 'organization', action: 'edit', order: 20 },
    { label: 'As minhas tarefas', path: 'tasks', area: 'client', icon: ListTodo, resource: 'task', order: 15 },
    { label: 'Equipa', path: 'team', area: 'client', icon: Users, resource: 'member', order: 25 },
  ],
})
