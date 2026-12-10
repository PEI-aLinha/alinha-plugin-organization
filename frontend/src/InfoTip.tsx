import { useId, useState, type ReactNode } from 'react'
import { Info } from 'lucide-react'

/**
 * The (i) on the label row of a field, at its right edge (put it in a `relative` wrapper: the label itself must stay
 * plain text, or the tip would become part of the input's name). Replaces the always-visible hint (organization#41): the explanation shows on hover or focus instead of taking space under
 * every field. A button, so keyboard and touch users reach it; Escape closes it, and the text stays in the DOM so a
 * screen reader reads it with the button.
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const tipId = useId()
  const [pinned, setPinned] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const open = pinned || hovered || focused
  return (
    <span className="absolute right-0 top-0 inline-flex"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <button type="button" aria-label={label} aria-describedby={tipId} aria-expanded={open}
        onClick={(e) => {
          e.preventDefault()
          if (open) { setPinned(false); setHovered(false); setFocused(false) } else setPinned(true)
        }}
        onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setPinned(false); setHovered(false) }}
        onKeyDown={(e) => { if (e.key === 'Escape') { setPinned(false); setHovered(false); setFocused(false) } }}
        className="grid size-5 place-items-center rounded-full text-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal">
        <Info className="size-4" aria-hidden />
      </button>
      <span id={tipId} role="tooltip" hidden={!open}
        className="absolute right-0 top-full z-20 mt-1.5 w-64 rounded-[10px] bg-ink px-3 py-2 text-[0.8125rem] font-normal text-white shadow-lg">
        {children}
      </span>
    </span>
  )
}
