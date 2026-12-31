import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import type { TagReferenceLink } from '@/hooks/useTagRelationships';
import readingNotes from './readingNotes.json';
import subjectNotes from './subjectNotes.json';

const notes = new Map(Object.entries(readingNotes));
const topics = new Map(Object.entries(subjectNotes));
const prefix = 'editorial:knowledge-context-20261231-';

const related = {
  bisexual: ['bi-erasure', 'biromantic'],
  aids: ['hiv', 'hiv-testing', 'hiv-treatment'],
  hiv: ['hiv-testing', 'hiv-treatment', 'u-equals-u', 'aids', 'prep', 'pep'],
  'hiv-testing': ['window-period', 'pep'],
  'window-period': ['hiv-testing', 'pep'],
  'viral-load': ['u-equals-u', 'hiv-treatment'],
  'u-equals-u': ['viral-load', 'hiv-treatment'],
  prep: ['pep', 'doxy-pep'],
  pep: ['prep', 'doxy-pep'],
  'doxy-pep': ['pep', 'prep'],
  'domestic-violence': ['safety-planning'],
  'coercive-control': ['safety-planning'],
  'intimate-partner-violence': ['safety-planning'],
  'sexual-assault': ['safety-planning', 'pep'],
  'suicide-prevention': ['crisis-intervention'],
  'crisis-intervention': ['suicide-prevention'],
  addiction: ['harm-reduction', 'withdrawal', 'recovery'],
  dependence: ['withdrawal', 'recovery'],
  'substance-use-disorder': ['harm-reduction', 'recovery'],
  'polydrug-use': ['harm-reduction', 'overdose'],
  'drug-checking': ['harm-reduction'],
  'harm-reduction': ['drug-checking', 'overdose'],
};
const furtherReading = new Map(Object.entries(related));
const labels = new Map(
  Object.entries({
    'bi-erasure': ['Bi-Erasure', 'Bi erasure'],
    biromantic: ['Biromantisch', 'Biromantic'],
    hiv: ['HIV', 'HIV'],
    aids: ['Aids', 'AIDS'],
    'hiv-testing': ['HIV-Test', 'HIV testing'],
    'hiv-treatment': ['HIV-Therapie', 'HIV treatment'],
    'u-equals-u': ['U=U', 'U=U'],
    prep: ['PrEP', 'PrEP'],
    pep: ['PEP', 'PEP'],
    'doxy-pep': ['Doxy-PEP', 'Doxy-PEP'],
    'window-period': ['Diagnostisches Fenster', 'Window period'],
    'viral-load': ['Viruslast', 'Viral load'],
    'safety-planning': ['Sicherheitsplanung', 'Safety planning'],
    'suicide-prevention': ['Suizidprävention', 'Suicide prevention'],
    'crisis-intervention': ['Krisenintervention', 'Crisis intervention'],
    'harm-reduction': ['Schadensminderung', 'Harm reduction'],
    withdrawal: ['Entzug', 'Withdrawal'],
    recovery: ['Genesung', 'Recovery'],
    overdose: ['Überdosierung', 'Overdose'],
    'drug-checking': ['Drug Checking', 'Drug checking'],
  }),
);

export function ReadingNote({
  slug,
  references = [],
}: {
  slug: string;
  references?: TagReferenceLink[];
}) {
  const { i18n } = useTranslation();
  const de = i18n?.language?.startsWith('de');
  const lang = de ? 'de' : 'en';
  const editorial = notes.get(slug);
  const key = references
    .find((ref) => ref.source_type?.startsWith(prefix))
    ?.source_type.slice(prefix.length);
  const note = editorial ?? (key && topics.get(key));
  if (
    !note ||
    (!editorial &&
      !note.sources.every((url) =>
        references.some((r) => r.source_url === url && r.source_type === prefix + key),
      ))
  )
    return null;
  const support = slug === 'suicide-prevention' || slug === 'crisis-intervention';
  return (
    <aside
      lang={lang}
      className="my-4 max-w-reading space-y-2 border-l-2 border-primary pl-4 text-sm leading-relaxed"
    >
      <strong>
        {editorial
          ? de
            ? 'Redaktionelle Ergänzung'
            : 'Editorial note'
          : de
            ? 'Fachlicher Kontext'
            : 'Research context'}
      </strong>
      {editorial && (
        <time className="ml-2 text-13 text-muted-foreground" dateTime="2026-12-31">
          {de ? 'Stand 31.12.2026' : 'As of 31 Dec 2026'}
        </time>
      )}
      <p>{note[lang]}</p>
      {support && (
        <div className="flex flex-wrap gap-x-4 break-all [&_a]:underline">
          <a href="tel:143?oai_link_source=model_response_hotline">143</a>
          <a href="https://www.143.ch/hilfesuchende/hilfesuchende-kontakt/?oai_link_source=model_response_hotline">
            https://www.143.ch/hilfesuchende/hilfesuchende-kontakt/
          </a>
          <a href="https://www.143.ch/?oai_link_source=model_response_hotline">
            https://www.143.ch/
          </a>
        </div>
      )}
      {!editorial && (
        <p className="text-13 text-muted-foreground">
          {de
            ? 'Quellen zu diesem Abschnitt. Die genaue Bezeichnung kann in den Quellen fehlen.'
            : 'Sources for this section. The exact label may not appear in these sources.'}
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-13">
        {note.sources.map((url, index) => (
          <a key={url} className="underline" target="_blank" rel="noopener noreferrer" href={url}>
            {index + 1}. {new URL(url).hostname.replace(/^www\./, '')}
          </a>
        ))}
      </div>
      {furtherReading.has(slug) && (
        <div className="flex flex-wrap gap-x-4">
          {furtherReading.get(slug)?.map((target) => (
            <LocalizedLink className="underline" key={target} to={'/tags/' + target}>
              {labels.get(target)?.[de ? 0 : 1]}
            </LocalizedLink>
          ))}
        </div>
      )}
    </aside>
  );
}
