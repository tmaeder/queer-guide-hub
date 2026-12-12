import { profileEditPath, profileEditorSection } from '@/lib/profileEditing';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AtSign, Sparkles, Luggage } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { getProfileGap, dismissPrompt } from '@/lib/profileGaps';

interface GapPromptCardProps {
  profile: Record<string, unknown>;
}

/**
 * One gap-driven nudge, priority username > avatar > pronouns. Moved from the
 * settings hub to the profile Overview where the owner actually looks.
 */
export function GapPromptCard({ profile }: GapPromptCardProps) {
  const { t } = useTranslation();
  const navigate = useLocalizedNavigate();
  const [tick, setTick] = useState(0);
  void tick;

  const prompt = getProfileGap(profile);

  if (!prompt) return null;

  const dismiss = (kind: string) => {
    dismissPrompt(kind);
    setTick((t) => t + 1);
  };

  return (
    <div className="flex flex-wrap items-center gap-4 rounded-container border border-dashed border-border p-4">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
        {prompt.kind === 'username' ? (
          <AtSign size={18} aria-hidden="true" />
        ) : prompt.kind === 'travel' ? (
          <Luggage size={18} aria-hidden="true" />
        ) : (
          <Sparkles size={18} aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-bold">
          {t(`profile.gaps.${prompt.kind}.title`, { defaultValue: prompt.title })}
        </p>
        <p className="text-13 text-muted-foreground">
          {t(`profile.gaps.${prompt.kind}.body`, { defaultValue: prompt.body })}
        </p>
      </div>
      <div className="ms-auto flex gap-2">
        {prompt.kind !== 'username' && (
          <Button variant="ghost" size="sm" onClick={() => dismiss(prompt.kind)}>
            {t('profile.gaps.later', { defaultValue: 'Later' })}
          </Button>
        )}
        <Button
          size="sm"
          onClick={() =>
            navigate(
              profileEditPath(
                profile.user_id as string,
                profileEditorSection(prompt.section) ?? 'profile',
              ),
            )
          }
        >
          {t(`profile.gaps.${prompt.kind}.cta`, { defaultValue: prompt.cta })}
        </Button>
      </div>
    </div>
  );
}
