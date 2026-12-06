import { useId, useState } from 'react'
import { Search } from 'lucide-react'
import { Button, Field, TextInput } from '@alinha/ui'
import { CheckCard, CheckCardGroup } from './CheckCard'
import { SECTION_TITLE } from './labels'
import { annexSection, groupEntityTypes, type EntityTypeOption, type Nis2EntityType, type ScopeErrors, type ScopeForm } from './scopeForm'

/** At most this many search results, so the list stays short enough to read; the search is the way to narrow it. */
const MAX_RESULTS = 8

/** Lower case without accents: "agua" finds "Água potável". */
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt')

const sectionOf = (o: EntityTypeOption) => SECTION_TITLE[annexSection(o.reference)] ?? annexSection(o.reference)

/** The activities whose name or sector contains every word typed. */
export function searchActivities(options: readonly EntityTypeOption[], query: string): EntityTypeOption[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return options.filter((o) => {
    const text = fold(`${o.label} ${sectionOf(o)}`)
    return words.every((w) => text.includes(w))
  })
}

interface ActivitiesStepProps {
  options: readonly EntityTypeOption[]
  form: ScopeForm
  errors: ScopeErrors
  onToggle: (id: Nis2EntityType, on: boolean) => void
  onNone: (on: boolean) => void
}

/**
 * Step 1: what the company does (NIS2 entity types, annexes I and II). The likely ones for its sector come first; any
 * other is found by searching or in the full list by sector. The sector name is the hint, never the legal reference.
 */
export function ActivitiesStep({ options, form, errors, onToggle, onNone }: ActivitiesStepProps) {
  const errorId = useId()
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)
  const { suggested, sections } = groupEntityTypes([...options])
  const card = (o: EntityTypeOption) => (
    <CheckCard key={o.id} label={o.label} hint={sectionOf(o)} checked={form.entityTypes.includes(o.id)}
      onChange={(on) => onToggle(o.id, on)} />
  )
  // Ticked activities that are not suggested stay in sight, so a choice never hides behind a search.
  const chosenOthers = options.filter((o) => !o.suggested && form.entityTypes.includes(o.id))
  const results = searchActivities(options.filter((o) => !o.suggested && !form.entityTypes.includes(o.id)), query)

  return (
    <div className="flex flex-col gap-6">
      <p className="text-[0.9375rem] text-ink-soft">
        Marque tudo o que a empresa faz. É isto, e não só o setor, que decide se a lei de cibersegurança se aplica.
      </p>
      <CheckCardGroup legend={suggested.length > 0 ? 'Mais prováveis no seu setor' : 'Atividades escolhidas'}
        error={errors.entityTypes} errorId={errorId}>
        {suggested.map(card)}
        {chosenOthers.map(card)}
        <CheckCard label="Nenhuma destas atividades" hint="A empresa não faz nenhuma das atividades da lei."
          checked={form.noEntityType} onChange={onNone} />
      </CheckCardGroup>

      <div className="flex flex-col gap-3">
        <Field label="Procurar outra atividade" hint="Por exemplo: transportes, alimentar, nuvem, resíduos.">
          {(p) => (
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <TextInput id={p.id} aria-describedby={p.describedBy} type="search" value={query} className="pl-10"
                onChange={(e) => setQuery(e.target.value)} />
            </div>
          )}
        </Field>
        {query.trim() && (
          <div role="group" aria-label="Resultados da pesquisa" className="flex flex-col gap-2.5">
            {results.slice(0, MAX_RESULTS).map(card)}
            <p role="status" className="text-[0.8125rem] text-ink-soft">
              {results.length === 0 ? 'Nenhuma atividade com essas palavras.'
                : results.length > MAX_RESULTS ? `Mostramos ${MAX_RESULTS} de ${results.length}. Escreva mais palavras para encontrar a sua.` : ''}
            </p>
          </div>
        )}
        <Button variant="link" className="self-start" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Esconder a lista por setor' : 'Ver todas as atividades por setor'}
        </Button>
        {showAll && (
          <div className="flex flex-col gap-2">
            {sections.map((s) => (
              <details key={s.key} className="rounded-[12px] border border-line-soft px-4 py-3">
                <summary className="cursor-pointer text-[0.9375rem] font-semibold">{s.title}</summary>
                <div className="mt-3 flex flex-col gap-2.5">{s.options.map(card)}</div>
              </details>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
