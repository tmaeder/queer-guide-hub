import { useMutation } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';

export type ReportableContentType =
  'community_post' | 'post_comment' | 'profile' | 'group' | 'message';

export interface ReportContentInput {
  contentType: ReportableContentType;
  contentId: string;
  reason: string;
  details?: string;
  /**
   * Messages only: the decrypted text the reporter shares, plus its franking key
   * so the server can verify the text is what the sender sent.
   */
  evidence?: {
    content: string;
    frankingKey?: string;
    /** Up to 5 earlier messages the reporter chose to include, each verified the same way. */
    context?: { messageId: string; content: string; frankingKey?: string }[];
  };
}

/**
 * Files a user report into moderation_flags: report_message for chat messages
 * (end-to-end encrypted, so the reporter supplies the text), report_content
 * for everything else.
 */
export function useReportContent() {
  return useMutation({
    mutationFn: async (input: ReportContentInput): Promise<string> => {
      const details = input.details?.trim() ? input.details.trim() : undefined;
      if (input.contentType === 'message') {
        const { data, error } = await untypedRpc<string>('report_message', {
          p_message_id: input.contentId,
          p_reason: input.reason,
          p_details: details ?? null,
          p_content: input.evidence?.content ?? null,
          p_franking_key: input.evidence?.frankingKey ?? null,
          // Sent only when chosen, so a plain report also matches the older
          // 5-argument function during a deploy that lands before the migration.
          ...(input.evidence?.context?.length
            ? {
                p_context: input.evidence.context.map((c) => ({
                  message_id: c.messageId,
                  content: c.content,
                  franking_key: c.frankingKey ?? null,
                })),
              }
            : {}),
        });
        if (error) throw error;
        return data as string;
      }
      const { data, error } = await supabase.rpc('report_content', {
        p_content_type: input.contentType,
        p_content_id: input.contentId,
        p_reason: input.reason,
        p_details: details,
      });
      if (error) throw error;
      return data as string;
    },
  });
}
