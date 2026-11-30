import { useTranslation } from 'react-i18next';
import { ExternalLink } from '@/components/icons';
import { SidebarCard, SidebarRow } from '@/components/transit/SidebarCard';
import type { TagLegalSourceRow } from '@/hooks/usePageFetchers';

/**
 * The expert restatement of law a tag's definition came from.
 *
 * Third sibling of TagLegalSource and TagClinicalSource, and a separate card for the
 * same reason those two are separate: "Source of law", "Clinical guidance" and
 * "Guiding principles" are three different claims about what kind of authority a
 * citation carries, and a reader who sees one under another's heading draws the wrong
 * conclusion about all of them.
 *
 * THE HEADING IS THE POINT OF THIS CARD. The Yogyakarta Principles are the reason it
 * exists: they restate how existing international human rights law applies to sexual
 * orientation and gender identity, and they were adopted by a meeting of human-rights
 * experts rather than by any state or intergovernmental body — which the 2017 document
 * says in its own words. Rendering them under "Source of law" would tell a reader a
 * state had bound itself to them. It has not. The card says so in as many words
 * rather than leaving the distinction to the heading alone, because a traveller
 * deciding what protection they can expect somewhere needs to know that these
 * principles are widely cited and not directly enforceable.
 *
 * THE YEAR RENDERS, like the clinical card's edition and unlike the legal card's
 * optional `adopted_year`. There are two Yogyakarta documents eleven years apart and
 * the later one COMPLEMENTS rather than replaces the earlier, so which one a
 * definition rests on changes what it covers — gender expression and sex
 * characteristics are in the 2017 document and not the 2006 one. It is also why the
 * publishing CHECK requires `adopted_year` for a soft-law row where it requires
 * `jurisdiction` for a legal one.
 *
 * NO JURISDICTION ROW, deliberately, even though `TagLegalSourceRow` carries the
 * field. The publishing CHECK forbids a jurisdiction on this type — stamping 'INT'
 * would re-assert the intergovernmental scope the type exists to deny — so a value
 * here could only have arrived by a route the constraint does not cover, and
 * rendering it would launder exactly the wrong claim.
 *
 * Renders nothing when there is no citation — the ProvenanceLine convention that a
 * module with no data does not draw an empty box.
 */

export function TagSoftLawSource({ sources }: { sources: TagLegalSourceRow[] }) {
  const { t } = useTranslation();

  // A row missing its title or URL is skipped rather than rendered as a bare link.
  // The DB CHECK already forbids publishing one; this guards a row that reached the
  // client some other way, and a naked URL under a principles heading is exactly the
  // half-claim this card exists to avoid.
  const cited = sources.filter((s) => s.official_title && s.source_url);
  if (cited.length === 0) return null;

  return (
    <SidebarCard eyebrow={t('tags.detail.guidingPrinciples', 'Guiding principles')}>
      {cited.map((s) => (
        <div key={s.id} className="mb-4 last:mb-0">
          <a
            href={s.source_url as string}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-start gap-1.5 text-13 font-bold leading-snug"
          >
            <ExternalLink size={12} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{s.official_title}</span>
          </a>
          {s.claim_summary && <p className="mt-1 text-13 opacity-75">{s.claim_summary}</p>}
          {s.adopted_year != null && (
            <div className="mt-2">
              <SidebarRow
                label={t('tags.detail.principlesAdopted', 'Adopted')}
                value={s.adopted_year}
              />
            </div>
          )}
        </div>
      ))}
      <p className="mt-4 border-t border-border-hairline pt-4 text-13 opacity-75">
        {t(
          'tags.detail.notBindingLaw',
          'These principles restate how existing human rights law applies. They were adopted by legal experts, not by states, so they are widely cited but not directly enforceable. What a country actually guarantees is recorded country by country.',
        )}
      </p>
    </SidebarCard>
  );
}

export default TagSoftLawSource;
