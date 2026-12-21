import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

const queryKey = ['website-enrichment-review'];

export function useWebsiteEnrichmentReview() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const results = useQuery({
    queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('content_enrichment_suggestions')
        .select('id, record_type, record_id, field, value, source_url, method, confidence')
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
        .order('id')
        .limit(100);
      if (error) throw error;
      return data;
    },
  });
  const decision = useMutation({
    mutationFn: async (accept: boolean) => {
      const { error } = await supabase.rpc('decide_content_enrichment', {
        p_ids: selected,
        p_accept: accept,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      setSelected([]);
      await queryClient.invalidateQueries({ queryKey });
      toast.success('Review recorded');
    },
    onError: () => toast.error('Could not record review'),
  });
  return { selected, setSelected, results, decision };
}
