/** A timed-out RPC transaction rolls back, so one retry cannot partially repeat erasure. */
export async function retryStatementTimeout<T extends { error: { code?: string } | null }>(
  execute: () => PromiseLike<T>,
): Promise<T> {
  const result = await execute()
  return result.error?.code === '57014' ? await execute() : result
}
