/** Auth providers and transport clients can reject with an Error or a plain
 * JSON error object. Read their shared contract without assuming an Error class.
 */
export function errorMessage(error: unknown, fallback = 'Unknown error'): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string')
    return error.message;
  return typeof error === 'string' ? error : fallback;
}
