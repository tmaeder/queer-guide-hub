import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs } from '@/components/ui/tabs';
import { X, Plus, Search, Tag as TagIcon } from '@/components/icons';
import { useCentralizedTags, CentralizedTag } from '@/hooks/useCentralizedTags';

interface TagSelectorProps {
  selectedTags: string[];
  onTagsChange: (tags: string[]) => void;
  placeholder?: string;
  maxTags?: number;
  allowCustomTags?: boolean;
  categories?: string[];
  className?: string;
  borderless?: boolean;
  /** Inline filter use: no "Tags" label and no "n/max selected" counter. */
  compact?: boolean;
}
export const TagSelector = ({
  selectedTags,
  onTagsChange,
  placeholder,
  maxTags = 10,
  allowCustomTags = false,
  className,
  borderless = false,
  compact = false,
}: TagSelectorProps) => {
  const { t } = useTranslation();
  const { allTags, tagsByCategory, searchTags } = useCentralizedTags();
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CentralizedTag[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.trim()) {
      const results = await searchTags(
        query,
        activeCategory === 'all' ? undefined : activeCategory,
      );
      setSearchResults(results);
    } else {
      setSearchResults([]);
    }
  };
  const addTag = (tagName: string) => {
    if (!selectedTags.includes(tagName) && selectedTags.length < maxTags) {
      onTagsChange([...selectedTags, tagName]);
    }
  };
  const removeTag = (tagName: string) => {
    onTagsChange(selectedTags.filter((tag) => tag !== tagName));
  };
  // Filter out the placeholder "none"/empty rows that leaked in from
  // legacy ingestion. They have no semantic value as a filter facet.
  const dropEmpty = <T extends { name?: string | null }>(tags: T[]): T[] =>
    tags.filter((t) => t.name && t.name.toLowerCase() !== 'none');

  const getTagsToShow = () => {
    if (searchQuery.trim() && searchResults.length > 0) {
      return dropEmpty(searchResults);
    }
    if (activeCategory === 'all') {
      return dropEmpty(allTags).slice(0, 50);
    }
    return dropEmpty(tagsByCategory.find((cat) => cat.category === activeCategory)?.tags || []);
  };
  return (
    <div className={className}>
      {!compact && <Label className="text-sm font-medium">{t('tagSelector.label', 'Tags')}</Label>}

      {/* Selected Tags */}
      {selectedTags.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-2 mb-4">
          {selectedTags.map((tagName) => {
            const tag = allTags.find((t) => t.name === tagName);
            return (
              <Badge
                key={tagName}
                variant="secondary"
                className={borderless ? 'border-0' : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  paddingRight: 4,
                  ...(tag
                    ? {
                        backgroundColor: `${tag.color}20`,
                        borderColor: tag.color,
                      }
                    : {}),
                }}
              >
                <TagIcon size={12} />
                {tagName}
                <Button
                  variant="ghost"
                  size="sm"
                  style={{ height: 16, width: 16 }}
                  className="p-0"
                  onClick={() => removeTag(tagName)}
                >
                  <X size={12} />
                </Button>
              </Badge>
            );
          })}
        </div>
      )}

      {/* Tag Selector */}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant={borderless ? 'soft' : 'outline'}
            role="combobox"
            aria-expanded={open}
            style={{ width: '100%', justifyContent: 'space-between' }}
            disabled={selectedTags.length >= maxTags}
          >
            <span className="flex items-center gap-2">
              <Plus size={16} />
              {selectedTags.length >= maxTags
                ? t('tagSelector.max', 'Maximum {{n}} tags selected', { n: maxTags })
                : (placeholder ?? t('tagSelector.placeholder', 'Select tags...'))}
            </span>
          </Button>
        </PopoverTrigger>

        <PopoverContent style={{ width: '100%' }} className="p-0" align="start">
          <div className="p-4 flex flex-col gap-4">
            {/* Search */}
            <div className="relative">
              <Search
                style={{
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  height: 16,
                  width: 16,
                }}
                className="absolute text-muted-foreground"
              />
              <Input
                className={borderless ? 'border-0 bg-surface-container' : undefined}
                placeholder={t('tagSelector.search', 'Search tags...')}
                value={searchQuery}
                onChange={(e) => handleSearch(e.target.value)}
                style={{ paddingLeft: 36 }}
              />
            </div>

            {/* Category Tabs */}
            <Tabs value={activeCategory} onValueChange={setActiveCategory}>
              <ScrollArea style={{ height: 300 }} className="mt-4">
                <div className="flex flex-col gap-2">
                  {getTagsToShow().map((tag) => (
                    <div
                      key={tag.id}
                      className={`flex items-center justify-between p-2 cursor-pointer transition-colors ${selectedTags.includes(tag.name) ? 'bg-primary/10' : 'hover:bg-muted'}`}
                      onClick={() => addTag(tag.name)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          addTag(tag.name);
                        }
                      }}
                      role="option"
                      tabIndex={0}
                      aria-selected={selectedTags.includes(tag.name)}
                    >
                      <div className="flex items-center gap-2 flex-1">
                        <div style={{ width: 12, height: 12, backgroundColor: tag.color }} />
                        <div className="flex-1">
                          <p className="font-medium text-sm">{tag.name}</p>
                          {tag.description && (
                            <p className="text-xs text-muted-foreground">{tag.description}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-muted-foreground text-xs">
                        <Badge variant="outline" className="text-xs">
                          {tag.category}
                        </Badge>
                        {tag.usage_count > 0 && <span>({tag.usage_count})</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </Tabs>

            {/* Custom Tag Input (if enabled) */}
            {allowCustomTags && (
              <div className="pt-4">
                <Label className="text-sm">
                  {t('tagSelector.createCustom', 'Create custom tag')}
                </Label>
                <div className="flex gap-2 mt-2">
                  <Input
                    placeholder={t('tagSelector.name', 'Tag name...')}
                    onKeyPress={(e) => {
                      if (e.key === 'Enter') {
                        const value = e.currentTarget.value.trim();
                        if (value && !selectedTags.includes(value)) {
                          addTag(value);
                          e.currentTarget.value = '';
                        }
                      }
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>

      {!compact && (
        <p className="text-xs text-muted-foreground mt-1">
          {t('tagSelector.count', '{{n}}/{{max}} tags selected', {
            n: selectedTags.length,
            max: maxTags,
          })}
        </p>
      )}
    </div>
  );
};
