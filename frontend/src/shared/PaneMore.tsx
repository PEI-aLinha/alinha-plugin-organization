import type { ReactNode } from 'react'
import { cn } from '@alinha/ui'

/**
 * Secondary actions or details folded away in the assistant's side pane: a small «summary» that opens a row of
 * buttons (or any content) below it. Only the pane uses it, so each row shows one line and one primary action.
 */
export function PaneMore({ summary, label, children, className }: {
  /** What the closed control shows, e.g. "Ações" or "…". */
  summary: ReactNode
  /** Accessible name when the summary is only an icon or an ellipsis. */
  label?: string
  children: ReactNode
  className?: string
}) {
  return (
    <details className={cn('group', className)}>
      <summary aria-label={label}
        className="inline-flex cursor-pointer items-center rounded-md px-2 py-0.5 text-[0.8125rem] font-semibold text-brand marker:content-none hover:bg-paper-soft [&::-webkit-details-marker]:hidden">
        {summary}
      </summary>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">{children}</div>
    </details>
  )
}
