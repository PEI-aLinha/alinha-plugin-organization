import { describe, expect, it } from 'vitest'
import { summarizeDay, type DayTask } from './myDay'

const TODAY = '2026-12-14'
const task = (over: Partial<DayTask>): DayTask => ({ id: crypto.randomUUID(), status: 'open', dueDate: null, title: 't', ...over })

describe('summarizeDay', () => {
  it('counts done against all tasks, so the progress never goes backwards when new work arrives only as open', () => {
    const day = summarizeDay([task({ status: 'done' }), task({ status: 'done' }), task({}), task({})], TODAY)
    expect(day.done).toBe(2)
    expect(day.total).toBe(4)
  })

  it('counts open tasks past their date as overdue, and those due in the next seven days as this week', () => {
    const day = summarizeDay([
      task({ dueDate: '2026-12-13' }),
      task({ dueDate: '2026-12-14' }),
      task({ dueDate: '2026-12-21' }),
      task({ dueDate: '2026-12-22' }),
      task({ dueDate: null }),
      task({ dueDate: '2026-12-01', status: 'done' }),
    ], TODAY)
    expect(day.overdue).toBe(1)
    expect(day.thisWeek).toBe(2)
  })

  it('names the next task: the earliest date first, overdue before anything, undated last', () => {
    const late = task({ dueDate: '2026-12-10', title: 'atrasada' })
    const soon = task({ dueDate: '2026-12-15', title: 'em breve' })
    const open = task({ dueDate: null, title: 'sem prazo' })
    expect(summarizeDay([open, soon, late], TODAY).next?.title).toBe('atrasada')
    expect(summarizeDay([open, soon], TODAY).next?.title).toBe('em breve')
    expect(summarizeDay([open], TODAY).next?.title).toBe('sem prazo')
  })

  it('has no next task when nothing is open', () => {
    const day = summarizeDay([task({ status: 'done' })], TODAY)
    expect(day.next).toBeNull()
    expect(day.overdue).toBe(0)
  })
})
