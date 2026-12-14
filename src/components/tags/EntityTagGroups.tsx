import { useTranslation } from 'react-i18next';
import { useEntityTagFacets, type TaggedEntityType, type TagFacet } from '@/hooks/useEntityTagging';
import { TagChipRow } from './TagChipRow';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';
import { useKinkCardTags } from '@/hooks/useKinkFilterTerms';

const FACETS: { id: TagFacet; label: string }[] = [
  { id: 'activity', label: 'Topics & activities' },
  { id: 'kink', label: 'Kinks & fetish interests' },
  { id: 'audience', label: 'Audience' },
  { id: 'service', label: 'Services' },
  { id: 'feature', label: 'Features' },
];
const CONTEXTS: Record<string, string> = {
  play: 'Play',
  facility: 'Facilities',
  theme: 'Theme',
  'dress-code': 'Dress code',
  'community-focus': 'Community focus',
};

export function EntityTagGroups({
  type,
  id,
  fallbackTags = [],
}: {
  type: TaggedEntityType;
  id: string;
  fallbackTags?: string[];
}) {
  const { t } = useTranslation();
  const { data = [] } = useEntityTagFacets(type, id);
  const { affirmed } = useAgeAffirmation();
  const safeFallback = useKinkCardTags(fallbackTags);
  const visible = data.filter((tag) => affirmed || !tag.is_adult);
  if (data.length === 0)
    return <TagChipRow tags={safeFallback} max={type === 'event' ? 6 : 16} more="expand" />;
  return (
    <div className="flex flex-col gap-4">
      {FACETS.map((facet) => {
        const tags = visible.filter((tag) => tag.facet === facet.id);
        if (tags.length === 0) return null;
        const contexts =
          facet.id === 'kink' ? [...new Set(tags.map((tag) => tag.context ?? ''))] : [''];
        return (
          <div key={facet.id}>
            <h3 className="mb-2 text-13 font-medium">
              {t(`tags.facets.${facet.id}`, facet.label)}
            </h3>
            <div className="flex flex-col gap-2">
              {contexts.map((context) => (
                <div key={context}>
                  {CONTEXTS[context] && (
                    <p className="mb-1 text-2xs text-muted-foreground">
                      {t(`tags.contexts.${context}`, CONTEXTS[context])}
                    </p>
                  )}
                  <TagChipRow
                    tags={tags
                      .filter((tag) => facet.id !== 'kink' || (tag.context ?? '') === context)
                      .map((tag) => ({ tag: tag.slug, name: tag.name }))}
                    max={12}
                    more="expand"
                  />
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
