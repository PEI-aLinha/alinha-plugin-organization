import { useId, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@alinha/ui'

interface CheckCardProps {
  label: string
  hint?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
}

/**
 * A checkbox as an option card, the multiple-choice twin of `RadioGroup`'s cards (prototype ScopeQuestionsPage
 * "AiUseGroup"). A native checkbox, so Space and screen readers work as usual: the label names it, the hint describes it.
 */
export function CheckCard({ label, hint, checked, onChange }: CheckCardProps) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  return (
    <label
      htmlFor={id}
      className={cn(
        'flex cursor-pointer items-start gap-3 rounded-[12px] border px-4 py-3.5 transition-colors duration-150',
        'has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-signal',
        checked ? 'border-brand bg-brand-soft' : 'border-line bg-paper hover:border-ink-soft',
      )}
    >
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)}
        aria-labelledby={`${id}-label`} aria-describedby={hintId} className="sr-only" />
      <span aria-hidden className={cn('mt-[3px] grid size-[18px] shrink-0 place-items-center rounded-[5px] border-2',
        checked ? 'border-brand bg-brand text-white' : 'border-line')}>
        {checked && <Check className="size-3" strokeWidth={3} />}
      </span>
      <span className="min-w-0">
        <span id={`${id}-label`} className={cn('block text-[0.9375rem]', checked ? 'font-bold text-brand' : 'text-ink')}>{label}</span>
        {hint && <span id={hintId} className="mt-0.5 block text-[0.8125rem] text-ink-soft">{hint}</span>}
      </span>
    </label>
  )
}

/** A list of option cards under a legend, with the question's message tied to it (focus lands here on a failed step). */
export function CheckCardGroup({ legend, error, errorId, columns = 1, children }: {
  legend: ReactNode
  error?: string
  errorId: string
  columns?: 1 | 2
  children: ReactNode
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5" aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1.5 text-[0.8125rem] font-semibold text-ink-soft">{legend}</legend>
      <div className={cn('grid gap-2.5', columns === 2 && 'sm:grid-cols-2')}>{children}</div>
      {error && <p id={errorId} role="alert" className="text-[0.8125rem] font-semibold text-danger">{error}</p>}
    </fieldset>
  )
}
