import { useEffect, useState } from 'react'
import { ApiError } from '@alinha/plugin-sdk'

const SECOND_MS = 1000
const MINUTE_S = 60

/** The `Retry-After` of a 429 in seconds, or 0: only "too many attempts" asks the person to wait. */
function retryAfterOf(error: unknown): number {
  return error instanceof ApiError && error.status === 429 && error.retryAfter ? error.retryAfter : 0
}

/**
 * Seconds left before trying again after a 429 with `Retry-After` (alinha#220), counting down to 0. 0 for any other
 * error, or none. A new error starts the count again.
 */
export function useRetryWait(error: unknown): number {
  const wait = retryAfterOf(error)
  const [left, setLeft] = useState(wait)
  const [countedFor, setCountedFor] = useState(error)
  // A new error: adjust the state while rendering (React's pattern for state that follows a prop), not in an effect.
  if (countedFor !== error) {
    setCountedFor(error)
    setLeft(wait)
  }
  useEffect(() => {
    if (!wait) return undefined
    const end = Date.now() + wait * SECOND_MS
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / SECOND_MS))
      setLeft(remaining)
      if (remaining === 0) clearInterval(timer)
    }, SECOND_MS)
    return () => clearInterval(timer)
  }, [error, wait])
  return left
}

/** "Pode tentar de novo dentro de 58 minutos." Seconds under a minute, whole minutes (rounded up) above. */
export function retryWaitMessage(seconds: number): string {
  if (seconds < MINUTE_S) return `Pode tentar de novo dentro de ${seconds === 1 ? '1 segundo' : `${seconds} segundos`}.`
  const minutes = Math.ceil(seconds / MINUTE_S)
  return `Pode tentar de novo dentro de ${minutes === 1 ? '1 minuto' : `${minutes} minutos`}.`
}

/**
 * What to say after a 429 with `Retry-After`, instead of the server's "try again later": how long is left, then that
 * the person may try again. Null for any other error, which keeps its own message.
 */
export function tooManyAttemptsMessage(error: unknown, secondsLeft: number): string | null {
  if (!retryAfterOf(error)) return null
  return secondsLeft > 0 ? `Foram feitas demasiadas tentativas. ${retryWaitMessage(secondsLeft)}` : 'Já pode tentar de novo.'
}
