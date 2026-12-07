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

/** Most private first — the order breaks ties for the main level on first load. */
const TIERS: { value: KinkTier; label: string; hint: string }[] = [
  { value: 'private', label: 'Only me', hint: 'Only you' },
  { value: 'unlocked', label: 'People I unlock', hint: 'Only people you unlock, one by one' },
  { value: 'matches', label: 'Matches', hint: 'Your mutual matches' },
  { value: 'members', label: 'Members', hint: 'Signed-in 18+ members who also opted in' },
];

/**
 * The tier most categories have. A tie keeps the level already shown, so one
 * exception change never flips the main level; with none shown yet, the more
 * private tier wins.
 */
function mainTier(tiers: KinkTier[], shown: KinkTier | null): KinkTier {
  const count = (tier: KinkTier) => tiers.filter((t) => t === tier).length;
  const most = Math.max(...TIERS.map((t) => count(t.value)));
  if (shown && count(shown) === most) return shown;
  return TIERS.find((t) => count(t.value) === most)?.value ?? 'private';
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
  const [shownMain, setShownMain] = useState<KinkTier | null>(null);

  if (draft.loadFailed) {
    return (
      <p className="text-sm text-muted-foreground">Could not load your checklist visibility.</p>
    );
  }
  if (!taxonomy || !draft.loaded) return null;

  const categories = taxonomy.categories;
  const main = mainTier(
    categories.map((c) => draft.get(c.id).tier),
    shownMain,
  );
  if (main !== shownMain) setShownMain(main);
  const differing = categories.filter((c) => draft.get(c.id).tier !== main);
  const listed = categories.filter((c) => draft.get(c.id).tier !== main || pinned.has(c.id));
  const addable = categories.filter((c) => draft.get(c.id).tier === main && !pinned.has(c.id));

  const setMain = (tier: KinkTier) => {
    if (tier === main) return;
    void draft.save(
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
    if (tier !== draft.get(categoryId).tier) void draft.save([{ category_id: categoryId, tier }]);
  };

  // Dating kink filters join kink_category_visibility, so a category with no row
  // stops matching. The wizard writes an explicit private row for each before moving on.
  const handleContinue = async () => {
    const stored = await draft.save(
      categories
        .filter((c) => !draft.has(c.id))
        .map((c) => ({ category_id: c.id, tier: 'private' as const, include_in_share: false })),
    );
    if (stored) onDone?.();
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
        <Button
          onClick={() => void handleContinue()}
          disabled={draft.isSaving}
          className="rounded-element"
        >
          Continue
        </Button>
      )}
    </div>
  );
}
