import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { AgeAffirmationModal } from '@/components/age-gate/AgeAffirmationModal';
import { syncAdultAffirmationCookie, useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useSafeMode } from '@/providers/SafeModeProvider';
import { HANKY_CODE } from '@/lib/flags';
import type { PublicHankySignal } from '@/types/cultural';
import { HankySignalChip } from './HankySignal';

async function fetchSignals(userId: string, reveal: boolean): Promise<PublicHankySignal[]> {
  if (!(await syncAdultAffirmationCookie())) {
    throw new Error('Age affirmation is temporarily unavailable.');
  }
  const response = await fetch(
    `/api/profiles/${encodeURIComponent(userId)}/hanky${reveal ? '?reveal=meaning' : ''}`,
    {
      credentials: 'same-origin',
    },
  );
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('Hanky signals are unavailable.');
  const body = (await response.json()) as { signals?: PublicHankySignal[] };
  return body.signals ?? [];
}

export function PublicHankySignals({ userId }: { userId: string }) {
  const safeMode = useSafeMode();
  const { affirmed } = useAgeAffirmation();
  const [requested, setRequested] = useState(false);
  const [reveal, setReveal] = useState(false);
  const query = useQuery({
    queryKey: ['public-hanky-signals', userId, reveal],
    queryFn: () => fetchSignals(userId, reveal),
    enabled: affirmed && !safeMode.enabled,
    retry: false,
    staleTime: 60_000,
  });

  if (safeMode.enabled) return null;
  if (!affirmed) {
    return (
      <section className="rounded-container bg-muted p-4" aria-label="Adult profile signals">
        <p className="text-13">This profile has an optional 18+ scene-signal section.</p>
        <Button className="mt-4" variant="outline" size="sm" onClick={() => setRequested(true)}>
          View 18+ signals
        </Button>
        <AgeAffirmationModal active={requested} onDecline={() => setRequested(false)} />
      </section>
    );
  }
  if (query.isLoading || query.isError || !query.data?.length) return null;

  return (
    <section className="rounded-container bg-muted p-4" aria-labelledby="public-hanky-heading">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="public-hanky-heading" className="text-title font-bold">
            Hanky signals
          </h2>
          <p className="text-2xs text-muted-foreground">
            Self-selected · public 18+ · meanings vary by city and decade
          </p>
        </div>
        {!reveal && (
          <Button variant="outline" size="sm" onClick={() => setReveal(true)}>
            Explain meanings
          </Button>
        )}
      </div>
      <ul className="mt-4 flex list-none flex-wrap gap-4 p-0">
        {query.data.map((signal) => {
          const entry = HANKY_CODE.find((candidate) => candidate.id === signal.registryId);
          if (!entry) return null;
          return (
            <li key={signal.id}>
              <HankySignalChip entry={entry} side={signal.side} />
              {reveal && signal.meaning && (
                <p className="mt-1 text-2xs">
                  {signal.meaning}
                  {signal.meaningRegion ? ` · ${signal.meaningRegion}` : ''}
                  {signal.meaningValidFrom ? ` · documented since ${signal.meaningValidFrom}` : ''}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
