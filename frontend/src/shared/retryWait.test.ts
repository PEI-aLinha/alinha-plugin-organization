import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { retryWaitMessage, tooManyAttemptsMessage, useRetryWait } from './retryWait'

describe('retryWaitMessage', () => {
  it('says the wait in seconds under a minute, in whole minutes above', () => {
    expect(retryWaitMessage(1)).toBe('Pode tentar de novo dentro de 1 segundo.')
    expect(retryWaitMessage(45)).toBe('Pode tentar de novo dentro de 45 segundos.')
    expect(retryWaitMessage(60)).toBe('Pode tentar de novo dentro de 1 minuto.')
    expect(retryWaitMessage(61)).toBe('Pode tentar de novo dentro de 2 minutos.')
    expect(retryWaitMessage(3434)).toBe('Pode tentar de novo dentro de 58 minutos.')
  })
})

describe('tooManyAttemptsMessage', () => {
  const tooMany = new ApiError(429, '/x', undefined, { code: 'TOO_MANY_REGISTRATIONS', detail: 'Tente mais tarde.' }, { retryAfter: 120 })

  it('says how long is left, then that the person may try again', () => {
    expect(tooManyAttemptsMessage(tooMany, 120)).toBe('Foram feitas demasiadas tentativas. Pode tentar de novo dentro de 2 minutos.')
    expect(tooManyAttemptsMessage(tooMany, 0)).toBe('Já pode tentar de novo.')
  })

  it('leaves any other error to its own message', () => {
    expect(tooManyAttemptsMessage(new ApiError(429, '/x'), 0)).toBeNull()
    expect(tooManyAttemptsMessage(new ApiError(409, '/x'), 0)).toBeNull()
  })
})

describe('useRetryWait', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('counts down the Retry-After of a 429 to zero', () => {
    const error = new ApiError(429, '/x', undefined, undefined, { retryAfter: 3 })
    const { result } = renderHook(() => useRetryWait(error))
    expect(result.current).toBe(3)
    act(() => vi.advanceTimersByTime(1000))
    expect(result.current).toBe(2)
    act(() => vi.advanceTimersByTime(5000))
    expect(result.current).toBe(0)
  })

  it('is zero for anything but a 429 with Retry-After', () => {
    expect(renderHook(() => useRetryWait(new ApiError(429, '/x'))).result.current).toBe(0)
    expect(renderHook(() => useRetryWait(new ApiError(503, '/x', undefined, undefined, { retryAfter: 60 }))).result.current).toBe(0)
    expect(renderHook(() => useRetryWait(null)).result.current).toBe(0)
  })

  it('starts again for a new error', () => {
    const { result, rerender } = renderHook(({ error }) => useRetryWait(error), {
      initialProps: { error: new ApiError(429, '/x', undefined, undefined, { retryAfter: 1 }) as unknown },
    })
    act(() => vi.advanceTimersByTime(2000))
    expect(result.current).toBe(0)
    rerender({ error: new ApiError(429, '/x', undefined, undefined, { retryAfter: 30 }) })
    expect(result.current).toBe(30)
  })
})
