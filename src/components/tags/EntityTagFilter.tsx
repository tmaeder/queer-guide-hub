import { useTranslation } from 'react-i18next';
import { MultiCombobox } from '@/components/events/MultiCombobox';
import {
  useEntityTagOptions,
  type TaggedEntityType,
  type TagFacet,
} from '@/hooks/useEntityTagging';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';

export function EntityTagFilter({
  type,
  facet,
  selected,
  onChange,
}: {
  type: TaggedEntityType;
  facet?: TagFacet;
  selected: string[];
  onChange: (tags: string[]) => void;
}) {
  const { t } = useTranslation();
  const { data = [], isLoading } = useEntityTagOptions(type, facet);
  const { affirmed } = useAgeAffirmation();
  const visible = data.filter((tag) => affirmed || !tag.is_adult || selected.includes(tag.slug));
  const label =
    facet === 'kink'
      ? t('tags.facets.kink', 'Kinks & fetish interests')
      : t('tags.filterLabel', 'Topics, kinks & services');
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      <MultiCombobox
        ariaLabel={label}
        placeholder={t('tags.filterPlaceholder', 'Choose tags…')}
        searchPlaceholder={t('tags.filterSearch', 'Search tags…')}
        emptyText={
          isLoading ? t('common.loading', 'Loading…') : t('tags.filterEmpty', 'No matching tags')
        }
        options={[
          ...visible.map((tag) => ({
            value: tag.slug,
            label: `${tag.name} (${tag.entity_count})`,
          })),
          ...selected
            .filter((slug) => !data.some((tag) => tag.slug === slug))
            .map((slug) => ({ value: slug, label: slug.replace(/-/g, ' ') })),
        ]}
        selected={selected}
        onChange={onChange}
      />
    </div>
  );
}
