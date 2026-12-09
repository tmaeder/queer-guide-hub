import type { Message } from '@/hooks/useMessaging';

type RunMessage = Pick<Message, 'sender_id' | 'message_type' | 'created_at'>;

/** Consecutive messages from one sender, at most five minutes apart. */
const RUN_GAP_MS = 5 * 60_000;
export function sameRun(a?: RunMessage, b?: RunMessage): boolean {
  if (!a || !b || a.sender_id !== b.sender_id) return false;
  if (a.message_type === 'system' || b.message_type === 'system') return false;
  return Math.abs(Date.parse(b.created_at) - Date.parse(a.created_at)) <= RUN_GAP_MS;
}
