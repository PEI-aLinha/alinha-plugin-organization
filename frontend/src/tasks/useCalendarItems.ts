import { useQueries } from '@tanstack/react-query'
import { buildCalendar, useApiQuery, useHost, type CalendarItem } from '@alinha/plugin-sdk'

interface RoadmapSummary { framework: string; frameworkTitle: string; validated: boolean }
interface RoadmapAction { id: string; title: string; dueOn: string | null; status?: string }
interface Roadmap { actions: RoadmapAction[] }
interface Summary { frameworks: { framework: string; validatedAt: string }[] }
interface DatedTask { id: string; title: string; dueDate: string | null; status: string; typeLabel: string; link: string | null }

const ROADMAPS_PATH = '/assessment/roadmaps'
const roadmapPath = (framework: string) => `/assessment/roadmap?framework=${encodeURIComponent(framework)}`
const SUMMARY_PATH = '/dashboard-reports/summary'
const TEAM_TASKS_PATH = '/organization/tasks'
const KEY = ['organization', 'calendar'] as const

/**
 * Everything with a date for the person, read only while the calendar is shown: their tasks (the whole team's for who manages them), the validated roadmap's
 * actions and the day each assessment should be redone. Each source is read only if the person may see it, so an
 * analyst gets their tasks and a responsible person the rest. A roadmap that is not there yet has no deadlines.
 */
export function useCalendarItems(mine: readonly DatedTask[], today: string, enabled: boolean) {
  const { can, api } = useHost()
  const manages = enabled && can('task', 'manage')
  const team = useApiQuery<DatedTask[]>([...KEY, 'team'], TEAM_TASKS_PATH, { enabled: manages })
  const list = useApiQuery<RoadmapSummary[]>([...KEY, 'roadmaps'], ROADMAPS_PATH, { enabled: enabled && can('roadmap', 'read') })
  const validated = (list.data ?? []).filter((r) => r.validated)
  const roadmaps = useQueries({
    queries: validated.map(({ framework }) => ({
      enabled,
      queryKey: [...KEY, 'roadmap', framework],
      queryFn: ({ signal }: { signal: AbortSignal }) => api<Roadmap>(roadmapPath(framework), { signal }),
    })),
  })
  const summary = useApiQuery<Summary>([...KEY, 'summary'], SUMMARY_PATH, { enabled: enabled && can('dashboard', 'read') })

  const pending = enabled && ((manages && team.isPending) || (can('roadmap', 'read') && list.isPending) || roadmaps.some((r) => r.isPending))
  // A source the person lost sight of between reads only costs the calendar its own dates, never the page.
  const items: CalendarItem[] = !enabled || pending ? [] : buildCalendar({
    actions: roadmaps.flatMap((r, i) => (r.data?.actions ?? []).map((a) => ({ ...a, dueOn: a.dueOn, frameworkTitle: validated[i]!.frameworkTitle }))),
    tasks: manages && team.data ? team.data : mine,
    frameworks: (summary.data?.frameworks ?? []).map((f) => ({ framework: f.framework, title: validated.find((r) => r.framework === f.framework)?.frameworkTitle ?? 'Avaliação', validatedAt: f.validatedAt })),
  }, today)
  return { items, isPending: pending }
}
