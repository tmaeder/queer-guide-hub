import { useMarketplaceTaxonomy } from '@/hooks/useMarketplaceTaxonomy';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { X } from '@/components/icons';
import { TagSelector } from '@/components/tags/TagSelector';
import { SizeChipGrid } from '@/components/marketplace/SizeChipGrid';
import { ToggleChip } from '@/components/ui/ToggleChip';
import { useAuth } from '@/hooks/useAuth';
import { useBodyProfile } from '@/hooks/useBodyProfile';
import { mySizeSlugs, mySizesToggle } from '@/lib/mySizes';
import { ColorSwatchGrid } from '@/components/marketplace/ColorSwatchGrid';
import type { MarketplaceFiltersInput } from '@/hooks/useMarketplace';
import {
  useMarketplaceFacets,
  useMarketplaceSubcategoryTiles,
  useMarketplaceDepartmentCounts,
  useMarketplaceAttributeVocab,
  useMarketplaceAttributeFacets,
} from '@/hooks/useMarketplaceQueries';
import {
  DEPARTMENT_ORDER,
  departmentOf,
  attributeFacetsForDepartment,
  type MarketplaceAttributeKind,
} from '@/lib/marketplaceTaxonomy';
import { PRICE_CEILING, isAttributeTag, hasActiveFilters } from '@/lib/marketplaceFilterParams';
import { useMarketplaceLabels } from './useMarketplaceLabels';
import { COMMUNITY_OWNED_OPTIONS } from './marketplaceFilterOptions';

const PRICE_MIN = 0;
const PRICE_MAX = 500;
const PRICE_STEP = 5;

const CURRENCY_OPTIONS = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'JPY', 'BRL', 'MXN'];

const VERIFIED_WINDOW_DAYS = [
  { value: 0, key: 'anyAge', label: 'Any age' },
  { value: 30, key: 'within30Days', label: 'Within 30 days' },
  { value: 90, key: 'within90Days', label: 'Within 90 days' },
  { value: 180, key: 'within6Months', label: 'Within 6 months' },
];

function prettifySlug(slug: string): string {
  return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const businessTypes = [
  { value: 'online', label: 'Online' },
  { value: 'physical', label: 'Physical' },
  { value: 'both', label: 'Both' },
];

interface MarketplaceFilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: MarketplaceFiltersInput;
  /** Full-replacement callback — every control applies immediately. */
  onFiltersChange: (next: MarketplaceFiltersInput) => void;
  includeAdult?: boolean;
  onIncludeAdultChange?: (next: boolean) => void;
  /** Live result count for the footer button. */
  resultCount?: number;
}

/**
 * The demoted "everything else" filter surface — the four highest-value
 * facets live as chips in the control bar; the long tail lives here.
 * All controls write straight to the shared (URL-backed) filter state.
 */
export function MarketplaceFilterSheet({
  open,
  onOpenChange,
  filters,
  onFiltersChange,
  includeAdult = false,
  onIncludeAdultChange,
  resultCount,
}: MarketplaceFilterSheetProps) {
  useMarketplaceTaxonomy();
  const { t } = useTranslation();
  const labels = useMarketplaceLabels();
  const { user } = useAuth();
  const { data: bodyProfile } = useBodyProfile(user?.id);

  const { data: facets } = useMarketplaceFacets({
    category: filters.category,
    subcategory: filters.subcategory,
    businessType: filters.businessType,
    includeAdult,
  });
  const { data: subcategoryOptions } = useMarketplaceSubcategoryTiles(null, includeAdult);
  const { data: departmentCountData } = useMarketplaceDepartmentCounts(includeAdult);
  const { data: attributeVocab } = useMarketplaceAttributeVocab();
  const { data: attributeFacets } = useMarketplaceAttributeFacets(
    filters.department,
    filters.subcategoryGroup,
    includeAdult,
  );
  const fmtCount = (n: number | undefined) =>
    n != null && n > 0 ? ` (${n.toLocaleString()})` : '';

  const patch = (p: Partial<MarketplaceFiltersInput>) => onFiltersChange({ ...filters, ...p });

  // Free-text location debounces locally; everything else applies instantly.
  const [location, setLocation] = useState(filters.location ?? '');
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setLocation(filters.location ?? '');
  }, [filters.location]);
  const locDebounce = useRef<ReturnType<typeof setTimeout>>(undefined);
  const handleLocation = (v: string) => {
    setLocation(v);
    clearTimeout(locDebounce.current);
    locDebounce.current = setTimeout(() => patch({ location: v.trim() || undefined }), 300);
  };

  const allTags = filters.tags ?? [];
  const attributeTags = allTags.filter(isAttributeTag);
  const vocabTags = allTags.filter((t) => !isAttributeTag(t));
  const setTags = (attrs: string[], vocab: string[]) => {
    const merged = [...vocab, ...attrs];
    patch({ tags: merged.length > 0 ? merged : undefined });
  };
  const toggleAttribute = (slug: string) => {
    const next = attributeTags.includes(slug)
      ? attributeTags.filter((s) => s !== slug)
      : [...attributeTags, slug];
    setTags(next, vocabTags);
  };

  const toggleCommunityOwned = (value: string) => {
    const cur = filters.communityOwned ?? [];
    const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
    patch({ communityOwned: next.length > 0 ? next : undefined });
  };

  const priceMin = filters.priceRange?.min ?? PRICE_MIN;
  const priceMax =
    filters.priceRange == null
      ? PRICE_MAX
      : filters.priceRange.max >= PRICE_CEILING
        ? PRICE_MAX
        : Math.min(filters.priceRange.max, PRICE_MAX);
  const priceTouched = filters.priceRange != null;

  // Department counts come straight from the gated RPC — matches the grid the
  // visitor will actually see (no more count/grid mismatch on adult umbrellas).
  const departmentCounts = new Map(departmentCountData.map((d) => [d.slug, d.count]));
  const departmentOptions = DEPARTMENT_ORDER.filter((d) => (departmentCounts.get(d) ?? 0) > 0);
  const visibleSubcategories = filters.department
    ? subcategoryOptions.filter((o) => departmentOf(o.slug) === filters.department)
    : subcategoryOptions;

  const handleDepartmentChange = (next: string) => {
    const dept = next === 'all' ? undefined : next;
    // Keep the drill-down coherent: drop a subcategory that left the umbrella.
    const sub =
      filters.subcategory && dept && departmentOf(filters.subcategory) !== dept
        ? undefined
        : filters.subcategory;
    patch({ department: dept, subcategory: sub });
  };

  const attributesByKind = (kind: MarketplaceAttributeKind) =>
    attributeVocab.filter((a) => a.kind === kind);

  // Which facets exist for the selected department (a catalogue-wide size
  // facet is meaningless). Size + color read column-derived counts and push
  // down as `size-<bare>` / `color-<bare>` URL tokens — bare values reach the
  // GENERATED sizes/colors arrays, so numeric sizes with no size-* tag filter
  // too. Everything else stays junction-backed vocab chips.
  const visibleKinds = attributeFacetsForDepartment(filters.department);
  const sizeOptions = attributeFacets.filter((f) => f.kind === 'size');
  const colorOptions = attributeFacets.filter((f) => f.kind === 'color');
  const selectedSizes = attributeTags
    .filter((t) => t.startsWith('size-'))
    .map((t) => t.slice('size-'.length));
  // Sizes saved under Settings > Body & about that this department stocks.
  const available = new Set(sizeOptions.map((o) => o.slug));
  const mySizes = mySizeSlugs(bodyProfile).filter((slug) => available.has(slug));
  const { on: mySizesOn, next: mySizesNext } = mySizesToggle(attributeTags, mySizes);
  const toggleMySizes = () => setTags(mySizesNext, vocabTags);
  const selectedColors = attributeTags
    .filter((t) => t.startsWith('color-'))
    .map((t) => t.slice('color-'.length));
  const chipKinds = (
    ['material', 'occasion', 'vibe', 'genre', 'fit'] as MarketplaceAttributeKind[]
  ).filter((k) => visibleKinds.includes(k));

  const clearAll = () => onFiltersChange(filters.search ? { search: filters.search } : {});

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader className="pb-2">
          <SheetTitle>{t('marketplace.bar.allFilters', 'All filters')}</SheetTitle>
        </SheetHeader>

        {onIncludeAdultChange && (
          <div className="mb-4 flex items-center justify-between gap-4 rounded-element px-4 py-2 bg-surface-container">
            <Label htmlFor="show-adult" className="text-13 text-muted-foreground">
              {t('marketplace.sheet.showAdult', 'Show adult products (18+)')}
            </Label>
            <Switch
              id="show-adult"
              checked={includeAdult}
              onCheckedChange={onIncludeAdultChange}
              aria-label={t('marketplace.sheet.showAdult', 'Show adult products (18+)')}
            />
          </div>
        )}

        <Accordion type="multiple" defaultValue={['type-category', 'price']} className="w-full">
          <AccordionItem value="type-category">
            <AccordionTrigger className="text-13 uppercase tracking-wide text-muted-foreground">
              {t('marketplace.sheet.typeCategory', 'Type & category')}
            </AccordionTrigger>
            <AccordionContent>
              <div className="grid grid-cols-1 gap-4 pt-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="department">
                    {t('marketplace.bar.department', 'Department')}
                  </Label>
                  <Select value={filters.department ?? ''} onValueChange={handleDepartmentChange}>
                    <SelectTrigger>
                      <SelectValue
                        placeholder={t('marketplace.sheet.selectDepartment', 'Select department')}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        {t('marketplace.bar.allDepartments', 'All departments')}
                      </SelectItem>
                      {departmentOptions.map((d) => (
                        <SelectItem key={d} value={d}>
                          {labels.department(d)}
                          {fmtCount(departmentCounts.get(d))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {/* Subcategory is a drill-down within a department — the
                    flat 550-slug merchant vocabulary was noise. */}
                {filters.department && (
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="subcategory">
                      {t('marketplace.sheet.category', 'Category')}
                    </Label>
                    <Select
                      value={filters.subcategory ?? ''}
                      onValueChange={(v) => patch({ subcategory: v === 'all' ? undefined : v })}
                    >
                      <SelectTrigger>
                        <SelectValue
                          placeholder={t('marketplace.sheet.selectCategory', 'Select category')}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">
                          {t('marketplace.allCategories', 'All categories')}
                        </SelectItem>
                        {visibleSubcategories.map((opt) => (
                          <SelectItem key={opt.slug} value={opt.slug}>
                            {prettifySlug(opt.slug)}
                            {fmtCount(facets.subcategory.get(opt.slug) ?? opt.count)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="attributes">
            <AccordionTrigger className="text-13 uppercase tracking-wide text-muted-foreground">
              {t('marketplace.sheet.attributes', 'Attributes')}
            </AccordionTrigger>
            <AccordionContent>
              <div className="flex flex-col gap-4 pt-2">
                {visibleKinds.includes('size') && sizeOptions.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label>{labels.kind('size')}</Label>
                      {mySizes.length > 0 && (
                        <ToggleChip pressed={mySizesOn} onPressedChange={toggleMySizes}>
                          {t('marketplace.sheet.mySizes', 'My sizes ({{sizes}})', {
                            sizes: mySizes.map((s) => s.toUpperCase()).join(', '),
                          })}
                        </ToggleChip>
                      )}
                    </div>
                    <SizeChipGrid
                      options={sizeOptions}
                      selected={selectedSizes}
                      onToggle={(bare) => toggleAttribute(`size-${bare}`)}
                    />
                  </div>
                )}
                {visibleKinds.includes('color') && colorOptions.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <Label>{labels.kind('color')}</Label>
                    <ColorSwatchGrid
                      options={colorOptions}
                      selected={selectedColors}
                      onToggle={(bare) => toggleAttribute(`color-${bare}`)}
                    />
                  </div>
                )}
                {chipKinds.map((kind) => {
                  const opts = attributesByKind(kind);
                  if (opts.length === 0) return null;
                  return (
                    <div key={kind} className="flex flex-col gap-2">
                      <Label>{labels.kind(kind)}</Label>
                      <div className="flex flex-wrap gap-2">
                        {opts.map((opt) => {
                          const active = attributeTags.includes(opt.slug);
                          return (
                            <button
                              key={opt.slug}
                              type="button"
                              onClick={() => toggleAttribute(opt.slug)}
                              aria-pressed={active}
                              className={`rounded-badge border px-2 py-1 text-xs transition-colors ${
                                active
                                  ? 'bg-foreground text-background'
                                  : 'border-border bg-background text-foreground hover:bg-muted'
                              }`}
                            >
                              {labels.tag(opt.slug, opt.name)}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="price">
            <AccordionTrigger className="text-13 uppercase tracking-wide text-muted-foreground">
              {t('marketplace.bar.price', 'Price')}
            </AccordionTrigger>
            <AccordionContent>
              <div className="flex flex-col gap-2 pt-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="price-range">
                    {t('marketplace.sheet.priceRangeUsd', 'Price range (USD)')}
                  </Label>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    ${priceMin}
                    {' – '}
                    {priceMax >= PRICE_MAX ? `$${PRICE_MAX}+` : `$${priceMax}`}
                  </span>
                </div>
                <Slider
                  id="price-range"
                  min={PRICE_MIN}
                  max={PRICE_MAX}
                  step={PRICE_STEP}
                  value={[priceMin, priceMax]}
                  onValueChange={(v) => {
                    if (!Array.isArray(v) || v.length !== 2) return;
                    patch({
                      priceRange: { min: v[0], max: v[1] >= PRICE_MAX ? PRICE_CEILING : v[1] },
                    });
                  }}
                  aria-label={t('marketplace.sheet.priceRange', 'Price range')}
                />
                {priceTouched && (
                  <button
                    type="button"
                    className="self-start text-xs text-muted-foreground underline underline-offset-2"
                    onClick={() => patch({ priceRange: undefined })}
                  >
                    {t('marketplace.sheet.resetPrice', 'Reset price')}
                  </button>
                )}
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="values">
            <AccordionTrigger className="text-13 uppercase tracking-wide text-muted-foreground">
              {t('marketplace.sheet.identityValues', 'Identity & values')}
            </AccordionTrigger>
            <AccordionContent>
              <div className="flex flex-col gap-4 pt-2">
                <div className="flex flex-col gap-2">
                  <Label>{t('marketplace.ownership', 'Ownership')}</Label>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {COMMUNITY_OWNED_OPTIONS.map((opt) => (
                      <label
                        key={opt.value}
                        className="flex cursor-pointer items-center gap-2 text-sm"
                      >
                        <Checkbox
                          checked={(filters.communityOwned ?? []).includes(opt.value)}
                          onCheckedChange={() => toggleCommunityOwned(opt.value)}
                          aria-label={labels.ownership(opt.value)}
                        />
                        {labels.ownership(opt.value)}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="product-tags">
            <AccordionTrigger className="text-13 uppercase tracking-wide text-muted-foreground">
              {t('marketplace.sheet.tags', 'Tags')}
            </AccordionTrigger>
            <AccordionContent>
              <div className="pt-2">
                <TagSelector
                  selectedTags={vocabTags}
                  onTagsChange={(next) => setTags(attributeTags, next)}
                  placeholder={t(
                    'marketplace.sheet.tagsPlaceholder',
                    'Filter by identity, product or service tags…',
                  )}
                  maxTags={10}
                  categories={['identity', 'business', 'commerce', 'product', 'service']}
                />
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="business-location">
            <AccordionTrigger className="text-13 uppercase tracking-wide text-muted-foreground">
              {t('marketplace.sheet.businessLocation', 'Business & location')}
            </AccordionTrigger>
            <AccordionContent>
              <div className="grid grid-cols-1 gap-4 pt-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="businessType">
                    {t('marketplace.sheet.businessType', 'Business type')}
                  </Label>
                  <Select
                    value={filters.businessType ?? ''}
                    onValueChange={(v) => patch({ businessType: v === 'all' ? undefined : v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t('marketplace.sheet.selectType', 'Select type')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        {t('marketplace.sheet.allTypes', 'All types')}
                      </SelectItem>
                      {businessTypes.map((type) => (
                        <SelectItem key={type.value} value={type.value}>
                          {t(`marketplace.sheet.businessTypes.${type.value}`, {
                            defaultValue: type.label,
                          })}
                          {fmtCount(facets.business_type.get(type.value))}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="location">{t('marketplace.sheet.location', 'Location')}</Label>
                  <Input
                    id="location"
                    placeholder={t('marketplace.sheet.locationPlaceholder', 'Enter city, state…')}
                    value={location}
                    onChange={(e) => handleLocation(e.target.value)}
                  />
                </div>
              </div>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="quality">
            <AccordionTrigger className="text-13 uppercase tracking-wide text-muted-foreground">
              {t('marketplace.sheet.qualityFreshness', 'Quality & freshness')}
            </AccordionTrigger>
            <AccordionContent>
              <div className="flex flex-col gap-4 pt-2">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="currency">{t('marketplace.sheet.currency', 'Currency')}</Label>
                    <Select
                      value={filters.currency || 'all'}
                      onValueChange={(v) => patch({ currency: v === 'all' ? undefined : v })}
                    >
                      <SelectTrigger id="currency">
                        <SelectValue
                          placeholder={t('marketplace.sheet.anyCurrency', 'Any currency')}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">
                          {t('marketplace.sheet.anyCurrency', 'Any currency')}
                        </SelectItem>
                        {CURRENCY_OPTIONS.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="verified">
                      {t('marketplace.sheet.lastVerified', 'Last verified')}
                    </Label>
                    <Select
                      value={String(filters.verifiedWithinDays ?? 0)}
                      onValueChange={(v) =>
                        patch({ verifiedWithinDays: Number(v) > 0 ? Number(v) : undefined })
                      }
                    >
                      <SelectTrigger id="verified">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {VERIFIED_WINDOW_DAYS.map((w) => (
                          <SelectItem key={w.value} value={String(w.value)}>
                            {t(`marketplace.sheet.${w.key}`, { defaultValue: w.label })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="in-stock" className="cursor-pointer">
                    {t('marketplace.sheet.hideSoldOut', 'Hide sold-out listings')}
                  </Label>
                  <Switch
                    id="in-stock"
                    checked={filters.availability !== 'any'}
                    onCheckedChange={(checked) =>
                      patch({ availability: checked ? 'in_stock' : 'any' })
                    }
                    aria-label={t('marketplace.sheet.hideSoldOut', 'Hide sold-out listings')}
                  />
                </div>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        <SheetFooter className="sticky bottom-0 mt-6 flex-row gap-2 bg-background pt-4">
          {hasActiveFilters(filters) && (
            <Button variant="outline" onClick={clearAll}>
              <X size={16} />
              {t('marketplace.bar.clearAll', 'Clear all')}
            </Button>
          )}
          <Button className="flex-1" onClick={() => onOpenChange(false)}>
            {resultCount != null
              ? t('marketplace.sheet.showCount', {
                  count: resultCount,
                  n: resultCount.toLocaleString(),
                  defaultValue: 'Show {{n}} results',
                })
              : t('marketplace.sheet.showResults', 'Show results')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
