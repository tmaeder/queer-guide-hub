import { useState, useEffect } from 'react';
import { untypedFrom } from '@/integrations/supabase/untyped';

export function useProfessions() {
  const [professions, setProfessions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchProfessions = async () => {
      setLoading(true);
      try {
        const { data, error } = await untypedFrom<{
          name: string;
          is_active: boolean;
          sort_order: number;
        }>('professions')
          .select('name')
          .eq('is_active', true)
          .order('sort_order', { ascending: true });
        if (error) throw error;
        setProfessions((data as { name: string }[]).map((r) => r.name));
      } catch (err) {
        console.error('Error fetching professions:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchProfessions();
  }, []);

  return { professions, loading };
}
