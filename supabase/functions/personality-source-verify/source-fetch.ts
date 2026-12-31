/** Combine the invocation signal with the original source-specific abort signal.
 * Passing the signal into fetch (not racing its promise) also covers response
 * body consumption, which continues after the fetch promise resolves. */
export function boundSourceFetch(invocationSignal: AbortSignal, fetcher: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    invocationSignal.throwIfAborted()
    const original = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const signal = original ? AbortSignal.any([invocationSignal, original]) : invocationSignal
    signal.throwIfAborted()
    return fetcher(input, {...init, signal})
  }
}
