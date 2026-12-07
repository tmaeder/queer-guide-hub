import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useKinkTaxonomy } from '@/hooks/useKinkTaxonomy';
import { useKinkVisibilityDraft } from '@/hooks/useKinkVisibilityDraft';
import { kinkLabel, type KinkTier } from '@/lib/kinks/types';

/** Most private first — the order also breaks ties for the main level. */
const TIERS: { value: KinkTier; label: string; hint: string }[] = [
  { value: 'private', label: 'Only me', hint: 'Only you' },
  { value: 'unlocked', label: 'People I unlock', hint: 'Only people you unlock, one by one' },
  { value: 'matches', label: 'Matches', hint: 'Your mutual matches' },
  { value: 'members', label: 'Members', hint: 'Signed-in 18+ members who also opted in' },
];

/** The tier most categories have; a tie goes to the more private tier. */
function mainTier(tiers: KinkTier[]): KinkTier {
  let best: KinkTier = 'private';
  let bestCount = -1;
  for (const { value } of TIERS) {
    const count = tiers.filter((t) => t === value).length;
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function TierSelect({
  value,
  onChange,
  id,
  label,
}: {
  value: KinkTier;
  onChange: (tier: KinkTier) => void;
  id?: string;
  label?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as KinkTier)}>
      <SelectTrigger id={id} aria-label={label} className="w-52 rounded-element">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TIERS.map((t) => (
          <SelectItem key={t.value} value={t.value} aside={t.hint}>
            {t.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Who can see the checklist: one main level plus per-category exceptions.
 * Saves on every change. `include_in_share` is kept as saved and not edited
 * here: no UI creates share links since #5463.
 */
export function KinkVisibilityStep({ onDone }: { onDone?: () => void }) {
  const { i18n } = useTranslation();
  const lang = i18n.language?.split('-')[0] ?? 'en';
  const { data: taxonomy } = useKinkTaxonomy();
  const draft = useKinkVisibilityDraft();
  // Categories added via "Add a category" — listed even while still at the main level.
  const [pinned, setPinned] = useState<Set<string>>(new Set());

  if (!taxonomy || !draft.loaded) return null;

  const categories = taxonomy.categories;
  const main = mainTier(categories.map((c) => draft.get(c.id).tier));
  const differing = categories.filter((c) => draft.get(c.id).tier !== main);
  const listed = categories.filter((c) => draft.get(c.id).tier !== main || pinned.has(c.id));
  const addable = categories.filter((c) => draft.get(c.id).tier === main && !pinned.has(c.id));

  const setMain = (tier: KinkTier) => {
    if (tier === main) return;
    draft.save(
      categories
        .filter((c) => draft.get(c.id).tier === main)
        .map((c) => ({ category_id: c.id, tier })),
    );
  };

  const setCategory = (categoryId: string, tier: KinkTier) => {
    if (tier === main) {
      setPinned((prev) => {
        const next = new Set(prev);
        next.delete(categoryId);
        return next;
      });
    }
    if (tier !== draft.get(categoryId).tier) draft.save([{ category_id: categoryId, tier }]);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="kink-visibility-main">Who can see your checklist</Label>
        <TierSelect id="kink-visibility-main" value={main} onChange={setMain} />
        <p className="text-13 text-muted-foreground">
          Your no&apos;s and hard limits are never shown to anyone.
        </p>
      </div>

      <details>
        <summary className="cursor-pointer text-sm font-medium">
          Different for some categories ({differing.length})
        </summary>
        <ul className="mt-2">
          {listed.map((cat) => {
            const name = kinkLabel(cat, lang);
            return (
              <li key={cat.id} className="flex flex-wrap items-center gap-2 py-2">
                <span className="min-w-40 flex-1 text-sm">{name}</span>
                <TierSelect
                  label={`Who can see ${name}`}
                  value={draft.get(cat.id).tier}
                  onChange={(tier) => setCategory(cat.id, tier)}
                />
              </li>
            );
          })}
        </ul>
        {addable.length > 0 && (
          <Select value="" onValueChange={(id) => setPinned((prev) => new Set(prev).add(id))}>
            <SelectTrigger aria-label="Add a category" className="mt-2 w-52 rounded-element">
              <SelectValue placeholder="Add a category" />
            </SelectTrigger>
            <SelectContent>
              {addable.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {kinkLabel(cat, lang)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </details>

      {onDone && (
        <Button onClick={onDone} className="rounded-element">
          Continue
        </Button>
      )}
    </div>
  );
}
