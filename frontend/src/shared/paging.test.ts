import { describe, expect, it } from 'vitest'
import { normalisePage } from './paging'

describe('normalisePage', () => {
  it('returns a page object as it is', () => {
    const page = { items: ['a'], total: 41, page: 2, pageSize: 20 }
    expect(normalisePage(page, 2, 20)).toBe(page)
  })

  it('cuts a plain array to the page asked for and counts the whole list', () => {
    const all = Array.from({ length: 45 }, (_, i) => i)
    expect(normalisePage(all, 2, 20)).toEqual({ items: [40, 41, 42, 43, 44], total: 45, page: 2, pageSize: 20 })
  })

  it('gives no items for a page past the end of an array', () => {
    expect(normalisePage([1, 2], 3, 20).items).toEqual([])
  })
})
