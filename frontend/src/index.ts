import { definePlugin } from '@alinha/plugin-sdk'
import { ListTodo, Scale, Settings, Users } from 'lucide-react'
import { OrganizationPage } from './pages/OrganizationPage'
import { forgetAll } from './registration/draft'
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
 *
 * Every page names the permission that opens it (alinha#209). The organization's profile and regulatory scope need
 * `organization:edit`: the Designated Officer manages them, and an analyst only works on their own tasks.
 */
/** The organization's profile and scope: the Designated Officer's pages. */
const MANAGE = { resource: 'organization', action: 'edit' }

export default definePlugin({
  id: 'organization',
  name: 'Organization',
  // The registration draft holds company and contact data in clear text: it must not outlive the session.
  onSignOut: forgetAll,
  routes: {
    onboarding: [
      { path: 'organization', handle: { title: 'Registo da organização', resource: 'organization', action: 'register' }, Component: RegistrationWizard },
      { path: 'invitation', handle: { title: 'Convite', resource: 'invitation', action: 'accept' }, Component: AcceptInvitationPage },
    ],
    client: [
      { path: 'organization', handle: { title: 'Organização', ...MANAGE }, Component: OrganizationPage },
      { path: 'organization/scope', handle: { title: 'Âmbito regulatório', ...MANAGE }, Component: ScopePage },
      { path: 'tasks', handle: { title: 'As minhas tarefas', resource: 'task' }, Component: TasksPage },
      { path: 'team', handle: { title: 'Equipa', resource: 'member' }, Component: TeamPage },
    ],
  },
  nav: [
    // `organization:edit` is held by the Designated Officer, not by the analyst (alinha#209).
    { label: 'Âmbito regulatório', shortLabel: 'Âmbito', path: 'organization/scope', area: 'client', icon: Scale, ...MANAGE, order: 20 },
    { label: 'Definições', path: 'organization', area: 'client', icon: Settings, ...MANAGE, order: 80 },
    { label: 'As minhas tarefas', shortLabel: 'Tarefas', path: 'tasks', area: 'client', icon: ListTodo, resource: 'task', order: 15, mobileOrder: 10 },
    { label: 'Equipa', path: 'team', area: 'client', icon: Users, resource: 'member', order: 75 },
  ],
})
