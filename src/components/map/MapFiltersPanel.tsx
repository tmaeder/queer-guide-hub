import React, { useState } from 'react';
import { Check } from '@/components/icons';
import { TrackLoader } from '@/components/transit/TrackLoader';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { cn } from '@/lib/utils';
import { hapticTrigger } from '@/hooks/useHaptics';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from 'react-i18next';
import type { MapFilterKey, MapShellFilters } from './MapShell.types';
import { useVenueCategoryOptions } from '@/lib/venueCategories';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { useCulturalNodes } from '@/hooks/useCulturalGraph';
import { useSafeMode } from '@/providers/SafeModeProvider';
import { useAgeAffirmation } from '@/hooks/useAgeAffirmation';

// Venue categories that carry real data. `other` is still excluded — filtering to a
// catch-all is meaningless — but the rest now come from the shared vocabulary rather
// than a hand-maintained list, which had dropped cafe / outdoor / shop / cruising.

// Curated from the most-used real `venues.tags` values so every option is a
// guaranteed array-overlap match (the column stores kebab-case strings, not
// display labels). Humanised for display.
const TAGS: { value: string; label: string }[] = [
  { value: 'lgbt-friendly', label: 'LGBT-friendly' },
  { value: 'gay-bar', label: 'Gay bar' },
  { value: 'gay-friendly', label: 'Gay-friendly' },
  { value: 'lgbtq-friendly', label: 'LGBTQ-friendly' },
  { value: 'cruising', label: 'Cruising' },
  { value: 'clothing-optional', label: 'Clothing-optional' },
  { value: 'casual', label: 'Casual' },
  { value: 'trendy', label: 'Trendy' },
  { value: 'good-for-groups', label: 'Good for groups' },
  { value: 'good-for-singles', label: 'Good for singles' },
  { value: 'good-for-dates', label: 'Good for dates' },
  { value: 'great-value', label: 'Great value' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'local-tips', label: 'Local tips' },
];

interface MapFiltersPanelProps {
  availableFilters: MapFilterKey[];
  filters: MapShellFilters;
  onFiltersChange: (filters: MapShellFilters) => void;
}

function SectionLabel({ children, count }: { children: React.ReactNode; count?: number }) {
  return (
    <div className="flex items-center gap-1.5 text-2xs uppercase tracking-wider text-muted-foreground">
      {children}
      {count != null && count > 0 && (
        <span className="grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-2xs font-bold normal-case tracking-normal text-background">
          {count}
        </span>
      )}
    </div>
  );
}

/** Same chip as the rest of the controls surface: an ink-bordered box that
 *  fills ink when it is on. The soft grey `bg-surface-container` pill this
 *  replaced read as disabled next to them. */
const chip =
  'inline-flex h-9 items-center gap-1.5 bg-muted rounded-element px-4 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:opacity-50';
const chipOn = 'bg-foreground text-background';
const chipOff = 'bg-background text-foreground hover:bg-foreground hover:text-background';

/**
 * Real, data-backed map filters: category (single-select chips), tags
 * (searchable multi-select), and a near-me radius toggle. Designed to sit
 * inside both the desktop filter popover and the mobile bottom sheet.
 * Time/era keep their dedicated inline popovers in the command bar.
 */
export const MapFiltersPanel = ({
  availableFilters,
  filters,
  onFiltersChange,
}: MapFiltersPanelProps) => {
  const CATEGORIES = useVenueCategoryOptions().filter((o) => o.value !== 'other');
  const { toast } = useToast();
  const { t } = useTranslation();
  const [locating, setLocating] = useState(false);
  const { affirmed: adultAffirmed, affirm: affirmAdultAccess } = useAgeAffirmation();
  const safeMode = useSafeMode();
  const showCulture = availableFilters.includes('culture');
  const { data: culturalNodes = [] } = useCulturalNodes({
    includeAdult: !safeMode.enabled && adultAffirmed,
  });

  const selectedTags = filters.tags ?? [];
  const selectedCulturalNodes = filters.culturalNodeIds ?? [];

  const setCategory = (value: string) => {
    hapticTrigger('nudge');
    const next = { ...filters };
    if (next.category === value) delete next.category;
    else next.category = value;
    onFiltersChange(next);
  };

  const toggleTag = (value: string) => {
    hapticTrigger('nudge');
    const has = selectedTags.includes(value);
    const tags = has ? selectedTags.filter((x) => x !== value) : [...selectedTags, value];
    const next = { ...filters };
    if (tags.length) next.tags = tags;
    else delete next.tags;
    onFiltersChange(next);
  };

  const toggleCulturalNode = (value: string) => {
    hapticTrigger('nudge');
    const has = selectedCulturalNodes.includes(value);
    const culturalNodeIds = has
      ? selectedCulturalNodes.filter((id) => id !== value)
      : [...selectedCulturalNodes, value];
    const next = { ...filters };
    if (culturalNodeIds.length) next.culturalNodeIds = culturalNodeIds;
    else delete next.culturalNodeIds;
    onFiltersChange(next);
  };

  const affirmAdultMap = async () => {
    await affirmAdultAccess();
  };

  const toggleNearMe = () => {
    hapticTrigger('nudge');
    if (filters.nearMe) {
      const next = { ...filters };
      delete next.nearMe;
      onFiltersChange(next);
      return;
    }
    if (!navigator.geolocation) {
      toast({
        title: t('map.geolocate.unsupported', { defaultValue: 'Geolocation unavailable' }),
        variant: 'destructive',
      });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onFiltersChange({
          ...filters,
          nearMe: { lat: pos.coords.latitude, lng: pos.coords.longitude, radiusKm: 10 },
        });
      },
      (err) => {
        setLocating(false);
        let title: string;
        switch (err.code) {
          case 1:
            title = t('map.geolocate.denied', {
              defaultValue: 'Location access is off — "Near me" needs your location',
            });
            break;
          case 2:
            title = t('map.geolocate.unavailable', {
              defaultValue: "Couldn't get your location — try again in a moment",
            });
            break;
          case 3:
            title = t('map.geolocate.timeout', {
              defaultValue: 'Location lookup timed out — try again',
            });
            break;
          default:
            title = t('map.geolocate.denied', {
              defaultValue: 'Location access is off — "Near me" needs your location',
            });
        }
        toast({ title });
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const showCategory = availableFilters.includes('category');
  const showTags = availableFilters.includes('tags');
  const showNearMe = availableFilters.includes('near-me');

  return (
    <div className="flex flex-col gap-4">
      {showCategory && (
        <div className="flex flex-col gap-2">
          <SectionLabel>Category</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => {
              const active = filters.category === c.value;
              return (
                <button
                  key={c.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(c.value)}
                  className={cn(chip, active ? chipOn : chipOff)}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showNearMe && (
        <div className="flex flex-col gap-2">
          <SectionLabel>Distance</SectionLabel>
          <button
            type="button"
            aria-pressed={!!filters.nearMe}
            onClick={toggleNearMe}
            disabled={locating}
            className={cn(chip, 'self-start', filters.nearMe ? chipOn : chipOff)}
          >
            {locating ? <TrackLoader size={14} /> : <TransitIcon name="near-you" size={18} />}
            {filters.nearMe ? 'Within 10 km of you' : 'Near me'}
          </button>
        </div>
      )}

      {showTags && (
        <div className="flex flex-col gap-2">
          <SectionLabel count={selectedTags.length}>Tags</SectionLabel>
          <Command className="bg-card rounded-container shadow-soft">
            <CommandInput placeholder="Search tags…" className="h-9" />
            <CommandList className="max-h-44">
              <CommandEmpty>No tags found.</CommandEmpty>
              <CommandGroup>
                {TAGS.map((tag) => {
                  const active = selectedTags.includes(tag.value);
                  return (
                    <CommandItem
                      key={tag.value}
                      value={tag.label}
                      onSelect={() => toggleTag(tag.value)}
                      className="flex items-center gap-2 cursor-pointer"
                    >
                      <Check
                        size={14}
                        className={cn('shrink-0', active ? 'opacity-100' : 'opacity-0')}
                      />
                      <span className="text-sm">{tag.label}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </div>
      )}
      {showCulture && (
        <div className="flex flex-col gap-2">
          <SectionLabel count={selectedCulturalNodes.length}>Visual culture</SectionLabel>
          <p className="text-xs text-muted-foreground">
            Approved flag and historic-symbol links only. Profiles and live personal locations are
            never shown.
          </p>
          <Command className="rounded-container bg-card shadow-soft">
            <CommandInput placeholder="Search flags and symbols…" className="h-9" />
            <CommandList className="max-h-52">
              <CommandEmpty>No published cultural signals found.</CommandEmpty>
              <CommandGroup>
                {culturalNodes
                  .filter((node) => node.artifact_kind !== 'wayfinding_concept')
                  .map((node) => {
                    const active = selectedCulturalNodes.includes(node.id);
                    return (
                      <CommandItem
                        key={node.id}
                        value={`${node.name} ${node.artifact_kind ?? ''}`}
                        onSelect={() => toggleCulturalNode(node.id)}
                        className="flex cursor-pointer items-center gap-2"
                      >
                        <Check
                          size={14}
                          className={cn('shrink-0', active ? 'opacity-100' : 'opacity-0')}
                        />
                        <span className="text-sm">{node.name}</span>
                        {node.era_label && (
                          <span className="ml-auto text-2xs text-muted-foreground">
                            {node.era_label}
                          </span>
                        )}
                      </CommandItem>
                    );
                  })}
              </CommandGroup>
            </CommandList>
          </Command>
          {safeMode.enabled && (
            <p className="text-2xs text-muted-foreground">
              Safe Mode is on, so adult Hanky signals are excluded.
            </p>
          )}
          {!safeMode.enabled && !adultAffirmed && (
            <button
              type="button"
              onClick={affirmAdultMap}
              className={cn(chip, chipOff, 'self-start')}
            >
              I am 18+ — enable isolated Hanky filters
            </button>
          )}
          {adultAffirmed && (
            <p className="text-2xs text-muted-foreground">
              18+ mode shows organizer-approved venue and event associations only—never people or
              live locations.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export default MapFiltersPanel;
