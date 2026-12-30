import {
  uploadPrivateImage,
  signPrivateImage,
  deletePrivateImage,
} from '@/lib/privateImageStorage';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { qk } from '@/lib/queryKeys';

export type JournalMood = 'joy' | 'good' | 'mixed' | 'tough';

export interface JournalEntry {
  id: string;
  trip_id: string;
  day_id: string | null;
  user_id: string;
  body: string;
  mood: JournalMood | null;
  photo_paths: string[];
  created_at: string;
  updated_at: string;
  /** Signed URLs resolved client-side, 1:1 with photo_paths. */
  photo_urls?: string[];
}

const KEY = (tripId: string) => qk.trip.facet(tripId, 'journal');

export function useTripJournal(tripId: string | undefined) {
  return useQuery({
    queryKey: tripId ? KEY(tripId) : qk.trip.facet('noop', 'journal'),
    enabled: !!tripId,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<JournalEntry[]> => {
      const { data, error } = await untypedFrom<JournalEntry>('trip_journal_entries')
        .select('*')
        .eq('trip_id', tripId!)
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      const entries = (data ?? []) as JournalEntry[];

      const allPaths = entries.flatMap((e) => e.photo_paths ?? []);
      if (allPaths.length > 0) {
        const signed = await Promise.all(
          allPaths.map(
            async (path) =>
              [path, await signPrivateImage('trip-photos', path).catch(() => null)] as const,
          ),
        );
        const urlByPath = new Map(signed);
        for (const e of entries) {
          e.photo_urls = (e.photo_paths ?? [])
            .map((p) => urlByPath.get(p))
            .filter((u): u is string => !!u);
        }
      }
      return entries;
    },
  });
}

export function useTripJournalMutations(tripId: string | undefined) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const invalidate = () => {
    if (tripId) void qc.invalidateQueries({ queryKey: KEY(tripId) });
  };

  const addEntry = useMutation({
    mutationFn: async (input: {
      body: string;
      mood: JournalMood | null;
      dayId?: string | null;
      photos?: File[];
    }) => {
      if (!user || !tripId) throw new Error('not ready');
      const paths: string[] = [];
      try {
        for (const file of input.photos ?? []) {
          const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().slice(0, 5);
          const path = `${tripId}/${user.id}/${crypto.randomUUID()}.${ext}`;
          await uploadPrivateImage('trip-photos', path, file);
          paths.push(path);
        }
        const { error } = await untypedFrom('trip_journal_entries').insert({
          trip_id: tripId,
          day_id: input.dayId ?? null,
          user_id: user.id,
          body: input.body.trim(),
          mood: input.mood,
          photo_paths: paths,
        });
        if (error) throw error;
      } catch (error) {
        await Promise.all(paths.map((path) => deletePrivateImage('trip-photos', path)));
        throw error;
      }
    },
    onSuccess: invalidate,
  });

  const deleteEntry = useMutation({
    mutationFn: async (entry: Pick<JournalEntry, 'id' | 'photo_paths'>) => {
      if (entry.photo_paths?.length) {
        // Storage objects first — a failed row delete keeps paths referenced.
        await Promise.all(entry.photo_paths.map((path) => deletePrivateImage('trip-photos', path)));
      }
      const { error } = await untypedFrom<JournalEntry>('trip_journal_entries')
        .delete()
        .eq('id', entry.id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  return { addEntry, deleteEntry };
}
