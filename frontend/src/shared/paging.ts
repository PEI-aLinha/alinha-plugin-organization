import { useEffect, useState } from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import type { components } from '@alinha/api-client'
import { useApiQuery } from '@alinha/plugin-sdk'

/** One page of a list: what `MemberPage` and `TaskPage` share (`items` of any list endpoint with optional paging). */
export type PageOf<T> = components['schemas']['PageMeta'] & { items: T[] }

/** What a list endpoint with optional paging answers: the whole array (no `page`) or a page object (with `page`). */
export type ListOrPage<T> = T[] | PageOf<T>

/**
 * The ONE place where the two answers of an optionally paged endpoint become one shape. A plain array is treated as the
 * whole list and cut to the page asked for, so a server that ignores `page` still shows a correct page.
 */
export function normalisePage<T>(data: ListOrPage<T>, page: number, pageSize: number): PageOf<T> {
  if (!Array.isArray(data)) return data
  return { items: data.slice(page * pageSize, (page + 1) * pageSize), total: data.length, page, pageSize }
}

/**
 * Reads one server page (`?page=&pageSize=`, page 0-based) and keeps the previous page on screen while the next loads,
 * so the table does not collapse and jump. The page asked for is clamped when the list shrinks (a removal on the last
 * page), so the table never lands on an empty page past the end.
 */
export function useServerPage<T>(queryKey: readonly unknown[], path: string, pageSize: number) {
  const [requested, setPage] = useState(0)
  const query = useApiQuery<ListOrPage<T>>([...queryKey], `${path}?page=${requested}&pageSize=${pageSize}`, { placeholderData: keepPreviousData })
  const data = query.data ? normalisePage(query.data, requested, pageSize) : undefined
  const lastPage = data ? Math.max(0, Math.ceil(data.total / pageSize) - 1) : 0
  // Past the end after a removal: ask for the last page that exists (the server answers a page past the end with no items).
  useEffect(() => { if (requested > lastPage && data) setPage(lastPage) }, [requested, lastPage, data])
  // `page` is the one of the rows on screen (not the one asked for), so the pager and the rows never disagree while loading.
  return { query, data, page: data ? Math.min(data.page, lastPage) : 0, setPage }
}
