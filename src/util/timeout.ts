import { NetworkError } from '../types/error'

/**
 * Rejects with a `NetworkError` if a promise takes too long.
 *
 * This does not cancel the underlying work,
 * since an injected `fetch` might not support abort signals.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((resolve, reject) => {
    timer = setTimeout(() => {
      reject(new NetworkError(message))
    }, ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    if (timer != null) clearTimeout(timer)
  }
}
