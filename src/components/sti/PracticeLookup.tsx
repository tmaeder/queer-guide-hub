import { useTranslation } from 'react-i18next';
import { Check, Droplet, Heart, Smile, Syringe } from '@/components/icons';
import { RiskMark } from '@/components/health/RiskMark';
import { transmissionRiskVisual } from '@/lib/stiRisk';
import { protectionIcon } from '@/lib/stiProtectionIcons';
import { exposuresFor, groupLabel, practiceDescription } from '@/lib/stiGuide/practiceLookup';
import type { Cell, PracticeGroup, Sti } from '@/lib/stiGuideModel';
import { cn } from '@/lib/utils';
import { TransitIcon } from '@/components/transit/TransitIcon';
import type { TransitIconName } from '@/components/transit/transitIconPaths';

/** One mark per practice group, so the chip wall scans by section. */
const GROUP_ICONS: Record<string, typeof Heart> = {
  anorectal: Heart,
  oral_touching: Smile,
  chems: Syringe,
  vaginal: Droplet,
};

interface Props {
  stis: readonly Sti[];
  /** The chart's practice groups, in column order. */
  groups: readonly PracticeGroup[];
  cells: readonly Cell[];
  methodsBySti: ReadonlyMap<string, { slug: string; label: string }[]>;
  picked: readonly string[];
  onPickedChange: (slugs: string[]) => void;
}

/**
 * Pick what you do; see every infection it can pass on, worst first, with what
 * protects against it. Protection is per infection — the data does not say
 * which method guards which practice, so this does not claim to.
 */
/** One mark per practice, from the shared icon set. Meaning, not anatomy. */
const PRACTICE_ICONS: Record<string, TransitIconName> = {
  'anal-penetration': 'toy-plug',
  fisting: 'hand',
  rimming: 'oral',
  'toy-sharing': 'toy-dildo',
  scat: 'microbe',
  fellatio: 'oral',
  kissing: 'lips',
  'sexual-caress': 'care',
  'mutual-masturbation': 'toy-stroker',
  'syringe-sharing': 'syringe',
  'straw-sharing': 'harm-reduction',
  'vaginal-penetration': 'drop',
  cunnilingus: 'oral',
};

export function PracticeLookup({
  stis,
  groups,
  cells,
  methodsBySti,
  picked,
  onPickedChange,
}: Props) {
  const { t, i18n } = useTranslation();
  // German capitalises nouns, so a practice keeps its case mid-sentence there.
  const inline = (label: string) => (i18n.language?.startsWith('de') ? label : label.toLowerCase());
  const practices = groups.flatMap((g) => g.practices);
  const { rows, none } = exposuresFor(picked, stis, practices, cells, methodsBySti);
  const toggle = (slug: string) =>
    onPickedChange(picked.includes(slug) ? picked.filter((x) => x !== slug) : [...picked, slug]);

  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        {groups.map((g) => {
          const Icon = GROUP_ICONS[g.group] ?? Heart;
          const label = groupLabel(g.group);
          return (
            <fieldset key={g.group} className="m-0 min-w-0 border-0 p-0">
              <legend className="mb-2 flex items-center gap-1.5 text-2xs font-bold uppercase tracking-label text-muted-foreground">
                <Icon size={14} aria-hidden />
                {label}
              </legend>
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {g.practices.map((p) => {
                  const on = picked.includes(p.slug);
                  return (
                    <li key={p.slug}>
                      <button
                        type="button"
                        aria-pressed={on}
                        title={practiceDescription(p.slug)}
                        onClick={() => toggle(p.slug)}
                        className={cn(
                          'inline-flex min-h-9 items-center gap-1.5 rounded-badge px-2.5 py-1.5 text-13 font-bold',
                          on
                            ? 'bg-foreground text-background'
                            : 'bg-card shadow-soft hover:bg-foreground hover:text-background',
                        )}
                      >
                        {on ? (
                          <Check size={14} aria-hidden />
                        ) : (
                          <TransitIcon
                            name={PRACTICE_ICONS[p.slug] ?? 'dot'}
                            size={14}
                            aria-hidden
                          />
                        )}
                        {p.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          );
        })}
      </div>

      <div aria-live="polite" className="mt-8">
        {picked.length === 0 ? (
          <p className="text-13 text-muted-foreground">
            {t('stiGuide.pickHint', 'Pick one or more. Results combine; the highest risk wins.')}
          </p>
        ) : (
          <div data-testid="practice-exposures">
            <p className="text-13 text-muted-foreground">
              {t('stiGuide.exposureCount', '{{n}} infections can pass this way.', {
                n: rows.length,
              })}
            </p>
            <ul className="m-0 mt-4 grid list-none gap-4 p-0 sm:grid-cols-2">
              {rows.map((r) => (
                <li key={r.sti.id} className="rounded-container bg-card p-4 shadow-soft">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <RiskMark
                      risk={r.risk}
                      blood={r.blood}
                      label
                      srLabel={`${transmissionRiskVisual(r.risk).label}${
                        r.blood ? ` — ${t('stiGuide.bloodNote', 'risk with blood')}` : ''
                      }`}
                    />
                    <span className="text-15 font-bold">{r.sti.name}</span>
                  </div>
                  <p className="mt-1 text-13 text-muted-foreground">
                    {t('stiGuide.via', 'via {{list}}', {
                      list: r.practices.map((p) => inline(p.label)).join(', '),
                    })}
                  </p>
                  {r.methods.length > 0 && (
                    <ul
                      className="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0"
                      aria-label={t('stiGuide.protectedBy', 'Protected by')}
                    >
                      {r.methods.map((m) => {
                        const MIcon = protectionIcon(m.slug);
                        return (
                          <li
                            key={m.slug}
                            className="inline-flex items-center gap-1 rounded-badge bg-muted px-2 py-0.5 text-2xs font-bold"
                          >
                            <MIcon size={12} aria-hidden />
                            {m.label}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="mt-2 text-2xs text-muted-foreground">
                    {t('stiGuide.source', 'Source')}: {r.source ?? 'Depistage.be'}
                  </p>
                </li>
              ))}
            </ul>
            {none.length > 0 && (
              <p className="mt-4 rounded-container border border-dashed border-input p-4 text-13 leading-relaxed text-muted-foreground">
                <strong className="text-foreground">
                  {t('stiGuide.noRouteFor', 'No documented route')}:
                </strong>{' '}
                {none.map((s) => s.name).join(', ')}.{' '}
                {t('stiGuide.notZero', 'Not the same as zero risk.')}
              </p>
            )}
            <p className="mt-4 text-13">
              <a href="#testing-h">{t('stiGuide.whenToTest', 'When to test after a risk')}</a>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
