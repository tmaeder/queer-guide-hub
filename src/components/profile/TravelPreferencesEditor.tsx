import { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ToggleChip } from '@/components/ui/ToggleChip';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Shield,
  DollarSign,
  Compass,
  Home,
  Users,
  User,
  Accessibility,
  Plane,
  MapPin,
  Martini,
  Landmark,
  Utensils,
  Trees,
  Mountain,
  Leaf,
  ShoppingBag,
  Palette,
  BookOpen,
  Palmtree,
  Hotel,
  Coffee,
  BedDouble,
  Building,
  Ear,
  Eye,
  Footprints,
  Headphones,
  TrainFront,
  BusFront,
  Car,
  Wallet,
  Banknote,
  Crown,
  HeartHandshake,
} from '@/components/icons';
import {
  fetchProfileTravelPreferences,
  fetchTravelPrefsHomeCity,
  guessHomeCityFromProfile,
  saveProfileTravelPreferences,
} from '@/hooks/useTravelPreferencesEditor';
import { useAuth } from '@/hooks/useAuth';
import {
  useUserTravelPreferences,
  useUpdateUserTravelPreferences,
  type TransportMode,
  type BudgetTier,
} from '@/hooks/useUserTravelPreferences';
import {
  CityCountryAutocomplete,
  type GeoSelection,
} from '@/components/trips/create/CityCountryAutocomplete';
import { useTranslation } from 'react-i18next';
import { qk } from '@/lib/queryKeys';

interface TravelPreferences {
  budget_level: string;
  safety_threshold: number;
  preferred_accommodation: string[];
  interests: string[];
  travel_style: string[];
  accessibility_needs: string[];
}

const DEFAULT_PREFS: TravelPreferences = {
  budget_level: 'mid_range',
  safety_threshold: 50,
  preferred_accommodation: ['hotel'],
  interests: [],
  travel_style: ['solo'],
  accessibility_needs: [],
};

type Option<T extends string = string> = { value: T; label: string; icon: typeof Plane };

function Chips<T extends string>({
  options,
  selected,
  onToggle,
}: {
  options: Option<T>[];
  selected: readonly string[];
  onToggle: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(({ value, label, icon: Icon }) => (
        <ToggleChip
          key={value}
          pressed={selected.includes(value)}
          onPressedChange={() => onToggle(value)}
          icon={<Icon size={14} aria-hidden="true" />}
        >
          {label}
        </ToggleChip>
      ))}
    </div>
  );
}

function SelectItems({ options }: { options: Option[] }) {
  return options.map(({ value, label, icon: Icon }) => (
    <SelectItem key={value} value={value}>
      <span className="inline-flex items-center gap-2">
        <Icon size={16} aria-hidden="true" />
        {label}
      </span>
    </SelectItem>
  ));
}

// budget_level (profiles.travel_preferences) uses 'mid_range'; user_travel_preferences uses 'mid'
const BUDGET_TO_TIER: Record<string, BudgetTier> = {
  budget: 'budget',
  mid_range: 'mid',
  luxury: 'luxury',
};

export function TravelPreferencesEditor() {
  const { t } = useTranslation();
  const INTERESTS: Option[] = [
    {
      value: 'nightlife',
      label: t('settings.travelPrefs.interests.nightlife', { defaultValue: 'Nightlife' }),
      icon: Martini,
    },
    {
      value: 'culture',
      label: t('settings.travelPrefs.interests.culture', { defaultValue: 'Culture' }),
      icon: Landmark,
    },
    {
      value: 'food',
      label: t('settings.travelPrefs.interests.food', { defaultValue: 'Food' }),
      icon: Utensils,
    },
    {
      value: 'nature',
      label: t('settings.travelPrefs.interests.nature', { defaultValue: 'Nature' }),
      icon: Trees,
    },
    {
      value: 'adventure',
      label: t('settings.travelPrefs.interests.adventure', { defaultValue: 'Adventure' }),
      icon: Mountain,
    },
    {
      value: 'wellness',
      label: t('settings.travelPrefs.interests.wellness', { defaultValue: 'Wellness' }),
      icon: Leaf,
    },
    {
      value: 'shopping',
      label: t('settings.travelPrefs.interests.shopping', { defaultValue: 'Shopping' }),
      icon: ShoppingBag,
    },
    {
      value: 'art',
      label: t('settings.travelPrefs.interests.art', { defaultValue: 'Art' }),
      icon: Palette,
    },
    {
      value: 'history',
      label: t('settings.travelPrefs.interests.history', { defaultValue: 'History' }),
      icon: BookOpen,
    },
    {
      value: 'beach',
      label: t('settings.travelPrefs.interests.beach', { defaultValue: 'Beach' }),
      icon: Palmtree,
    },
  ];

  const ACCOMMODATION_TYPES: Option[] = [
    {
      value: 'hotel',
      label: t('settings.travelPrefs.accommodation.hotel', { defaultValue: 'Hotel' }),
      icon: Hotel,
    },
    {
      value: 'bnb',
      label: t('settings.travelPrefs.accommodation.bnb', { defaultValue: 'B&B / Guesthouse' }),
      icon: Coffee,
    },
    {
      value: 'hostel',
      label: t('settings.travelPrefs.accommodation.hostel', { defaultValue: 'Hostel' }),
      icon: BedDouble,
    },
    {
      value: 'apartment',
      label: t('settings.travelPrefs.accommodation.apartment', { defaultValue: 'Apartment' }),
      icon: Building,
    },
  ];

  const ACCESSIBILITY_OPTIONS: Option[] = [
    {
      value: 'wheelchair',
      label: t('settings.travelPrefs.accessibility.wheelchair', { defaultValue: 'Wheelchair' }),
      icon: Accessibility,
    },
    {
      value: 'hearing',
      label: t('settings.travelPrefs.accessibility.hearing', { defaultValue: 'Hearing' }),
      icon: Ear,
    },
    {
      value: 'visual',
      label: t('settings.travelPrefs.accessibility.visual', { defaultValue: 'Visual' }),
      icon: Eye,
    },
    {
      value: 'mobility',
      label: t('settings.travelPrefs.accessibility.mobility', { defaultValue: 'Mobility' }),
      icon: Footprints,
    },
    {
      value: 'sensory',
      label: t('settings.travelPrefs.accessibility.sensory', { defaultValue: 'Sensory' }),
      icon: Headphones,
    },
  ];

  const TRANSPORT_OPTIONS: Option<TransportMode>[] = [
    {
      value: 'flight',
      label: t('settings.travelPrefs.transport.flight', { defaultValue: 'Flight' }),
      icon: Plane,
    },
    {
      value: 'rail',
      label: t('settings.travelPrefs.transport.rail', { defaultValue: 'Rail' }),
      icon: TrainFront,
    },
    {
      value: 'bus',
      label: t('settings.travelPrefs.transport.bus', { defaultValue: 'Bus' }),
      icon: BusFront,
    },
    {
      value: 'car',
      label: t('settings.travelPrefs.transport.car', { defaultValue: 'Car' }),
      icon: Car,
    },
  ];

  const BUDGET_OPTIONS: Option[] = [
    {
      value: 'budget',
      label: t('settings.travelPrefs.budget.budget', { defaultValue: 'Budget' }),
      icon: Wallet,
    },
    {
      value: 'mid_range',
      label: t('settings.travelPrefs.budget.midRange', { defaultValue: 'Mid-Range' }),
      icon: Banknote,
    },
    {
      value: 'luxury',
      label: t('settings.travelPrefs.budget.luxury', { defaultValue: 'Luxury' }),
      icon: Crown,
    },
  ];

  const STYLE_OPTIONS: Option[] = [
    {
      value: 'solo',
      label: t('settings.travelPrefs.style.solo', { defaultValue: 'Solo' }),
      icon: User,
    },
    {
      value: 'couple',
      label: t('settings.travelPrefs.style.couple', { defaultValue: 'Couple' }),
      icon: HeartHandshake,
    },
    {
      value: 'group',
      label: t('settings.travelPrefs.style.group', { defaultValue: 'Group' }),
      icon: Users,
    },
    {
      value: 'family',
      label: t('settings.travelPrefs.style.family', { defaultValue: 'Family' }),
      icon: Home,
    },
  ];

  const { user } = useAuth();
  const qc = useQueryClient();
  const [prefs, setPrefs] = useState<TravelPreferences>(DEFAULT_PREFS);
  const [loaded, setLoaded] = useState(false);
  const [preferredTransport, setPreferredTransport] = useState<TransportMode[]>([]);
  const [homeCity, setHomeCity] = useState<GeoSelection | null>(null);
  // A home city pre-filled from the profile address is a suggestion: it is not
  // saved with other changes until the member confirms it or picks another.
  const [homeCitySuggested, setHomeCitySuggested] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  const { data: travelPrefs } = useUserTravelPreferences();
  const updateTravelPrefs = useUpdateUserTravelPreferences();

  // The values the next save sends. Kept in a ref so a debounced or unmount
  // save never sends an older render's values.
  const latest = useRef({ prefs, preferredTransport, homeCity, homeCitySuggested });
  useEffect(() => {
    latest.current = { prefs, preferredTransport, homeCity, homeCitySuggested };
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const stored = await fetchProfileTravelPreferences(user.id);
      if (stored) {
        // travel_style was a single value before it became multi-select.
        const style = stored.travel_style as string | string[] | null | undefined;
        setPrefs({
          ...DEFAULT_PREFS,
          ...stored,
          travel_style: Array.isArray(style) ? style : style ? [style] : [],
        });
      }
      setLoaded(true);
    })();
  }, [user]);

  // Hydrate transport + home city from user_travel_preferences
  // Only once: after that, this editor's own saves are what changed the row,
  // and re-reading it mid-edit would undo a tap made while a save was running.
  const hydrated = useRef(false);
  useEffect(() => {
    if (!travelPrefs || hydrated.current) return;
    hydrated.current = true;
    setPreferredTransport(travelPrefs.preferred_transport ?? []);
    if (travelPrefs.home_city_id && !homeCity) {
      (async () => {
        const city = await fetchTravelPrefsHomeCity(travelPrefs.home_city_id!);
        if (city) setHomeCity(city);
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [travelPrefs]);

  // No home city saved yet: suggest one from the profile address.
  useEffect(() => {
    if (!user || homeCity || travelPrefs === undefined || travelPrefs?.home_city_id) return;
    let live = true;
    guessHomeCityFromProfile(user.id).then((city) => {
      if (live && city) {
        setHomeCity((cur) => cur ?? city);
        setHomeCitySuggested(true);
      }
    });
    return () => {
      live = false;
    };
  }, [user, travelPrefs, homeCity]);

  const saveNow = async () => {
    if (!user) return;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const v = latest.current;
    inFlight.current = true;
    setStatus('saving');
    try {
      await saveProfileTravelPreferences(user.id, v.prefs);
      const city = v.homeCitySuggested ? null : v.homeCity;
      await updateTravelPrefs.mutateAsync({
        budget_tier: BUDGET_TO_TIER[v.prefs.budget_level] ?? null,
        preferred_transport: v.preferredTransport,
        home_city_id: city?.cityId ?? null,
        home_country_id: city?.countryId ?? null,
      });
      void qc.invalidateQueries({ queryKey: qk.trip.details() });
      void qc.invalidateQueries({ queryKey: ['has-travel-prefs'] });
      setStatus('saved');
    } catch {
      setStatus('error');
    } finally {
      inFlight.current = false;
    }
  };
  const saveRef = useRef(saveNow);
  useEffect(() => {
    saveRef.current = saveNow;
  });

  // Every change saves shortly after the last edit, so a run of chip taps or a
  // slider drag is one write.
  const scheduleSave = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void saveRef.current(), 800);
  };

  // Leaving the section (or closing the sheet) sends what is still waiting.
  useEffect(
    () => () => {
      if (timer.current) void saveRef.current();
    },
    [],
  );
  // Closing the tab cannot wait for a save, so ask first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!timer.current && !inFlight.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const toggleTransport = (mode: TransportMode) => {
    setPreferredTransport((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode],
    );
    scheduleSave();
  };

  const toggleArrayItem = (
    key: 'interests' | 'preferred_accommodation' | 'accessibility_needs' | 'travel_style',
    value: string,
  ) => {
    setPrefs((prev) => ({
      ...prev,
      [key]: prev[key].includes(value)
        ? prev[key].filter((v) => v !== value)
        : [...prev[key], value],
    }));
    scheduleSave();
  };

  if (!loaded) return null;

  return (
    <div className="flex flex-col gap-6">
      {/* Budget */}
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center gap-2">
              <DollarSign size={18} />
              {t('settings.travelPrefs.budget.title', { defaultValue: 'Budget Level' })}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Select
            value={prefs.budget_level}
            onValueChange={(v) => {
              setPrefs((p) => ({ ...p, budget_level: v }));
              scheduleSave();
            }}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItems options={BUDGET_OPTIONS} />
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground mt-2 block">
            {t('settings.travelPrefs.budget.help', {
              defaultValue: 'Used to rank hotel and activity recommendations by price',
            })}
          </p>
        </CardContent>
      </Card>

      {/* Safety Threshold */}
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center gap-2">
              <Shield size={18} />
              {t('settings.travelPrefs.safety.title', { defaultValue: 'Safety Threshold' })}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm mb-4">
            {t('settings.travelPrefs.safety.help', {
              defaultValue: 'Minimum LGBTQ+ equality score for recommended destinations',
            })}
          </p>
          <Slider
            value={[prefs.safety_threshold]}
            onValueChange={([v]) => {
              setPrefs((p) => ({ ...p, safety_threshold: v }));
              scheduleSave();
            }}
            min={0}
            max={100}
            step={5}
          />
          <div className="flex justify-between text-xs text-muted-foreground mt-2">
            <span>{t('settings.travelPrefs.safety.any', { defaultValue: 'Any (0)' })}</span>
            <span>
              {t('settings.travelPrefs.safety.caution', { defaultValue: 'Caution (40)' })}
            </span>
            <span>{t('settings.travelPrefs.safety.safe', { defaultValue: 'Safe (70)' })}</span>
            <span>
              {t('settings.travelPrefs.safety.verySafe', { defaultValue: 'Very Safe (100)' })}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-2 block">
            {t('settings.travelPrefs.safety.current', {
              defaultValue:
                'Current: {{value}}. Destinations below this score will be deprioritized in recommendations (not hidden)',
              value: prefs.safety_threshold,
            })}
          </p>
        </CardContent>
      </Card>

      {/* Interests */}
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center gap-2">
              <Compass size={18} />
              {t('settings.travelPrefs.interests.title', { defaultValue: 'Travel Interests' })}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Chips
            options={INTERESTS}
            selected={prefs.interests}
            onToggle={(v) => toggleArrayItem('interests', v)}
          />
        </CardContent>
      </Card>

      {/* Accommodation */}
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center gap-2">
              <Home size={18} />
              {t('settings.travelPrefs.accommodation.title', {
                defaultValue: 'Preferred Accommodation',
              })}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Chips
            options={ACCOMMODATION_TYPES}
            selected={prefs.preferred_accommodation}
            onToggle={(v) => toggleArrayItem('preferred_accommodation', v)}
          />
        </CardContent>
      </Card>

      {/* Travel Style */}
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center gap-2">
              <Users size={18} />
              {t('settings.travelPrefs.style.title', { defaultValue: 'Travel Style' })}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Chips
            options={STYLE_OPTIONS}
            selected={prefs.travel_style}
            onToggle={(v) => toggleArrayItem('travel_style', v)}
          />
        </CardContent>
      </Card>

      {/* Accessibility */}
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center gap-2">
              <Accessibility size={18} />
              {t('settings.travelPrefs.accessibility.title', {
                defaultValue: 'Accessibility Needs',
              })}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Chips
            options={ACCESSIBILITY_OPTIONS}
            selected={prefs.accessibility_needs}
            onToggle={(v) => toggleArrayItem('accessibility_needs', v)}
          />
          <p className="text-xs text-muted-foreground mt-2 block">
            {t('settings.travelPrefs.accessibility.help', {
              defaultValue: "We'll prioritize accessible venues and hotels in your recommendations",
            })}
          </p>
        </CardContent>
      </Card>

      {/* Preferred Transport */}
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center gap-2">
              <Plane size={18} />
              {t('settings.travelPrefs.transport.title', { defaultValue: 'Preferred Transport' })}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Chips
            options={TRANSPORT_OPTIONS}
            selected={preferredTransport}
            onToggle={toggleTransport}
          />
          <p className="text-xs text-muted-foreground mt-2 block">
            {t('settings.travelPrefs.transport.help', {
              defaultValue: 'Trip transport suggestions prioritize your preferred modes',
            })}
          </p>
        </CardContent>
      </Card>

      {/* Home City */}
      <Card>
        <CardHeader>
          <CardTitle>
            <div className="flex items-center gap-2">
              <MapPin size={18} />
              {t('settings.travelPrefs.homeCity.title', { defaultValue: 'Home City' })}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <CityCountryAutocomplete
            value={homeCity}
            onChange={(city) => {
              setHomeCity(city);
              setHomeCitySuggested(false);
              scheduleSave();
            }}
            label={t('settings.travelPrefs.homeCity.label', { defaultValue: 'Home city' })}
            id="travel-prefs-home-city"
          />
          {homeCitySuggested && homeCity && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-13">
              <span>
                {t('settings.travelPrefs.homeCity.suggested', {
                  defaultValue: 'Suggested from your profile address. Not saved yet.',
                })}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setHomeCitySuggested(false);
                  scheduleSave();
                }}
              >
                {t('settings.travelPrefs.homeCity.keep', { defaultValue: 'Save as home city' })}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground mt-2 block">
            {t('settings.travelPrefs.homeCity.help', {
              defaultValue: 'Used as the default origin for flight, rail and bus deep-links',
            })}
          </p>
        </CardContent>
      </Card>

      {/* Saves as you go; one line says where that stands. */}
      {status === 'error' ? (
        <div role="alert" className="flex flex-wrap items-center gap-4 text-13 text-destructive">
          {t('settings.travelPrefs.saveFailed', {
            defaultValue: 'Your last change did not save.',
          })}
          <Button type="button" size="sm" variant="outline" onClick={() => void saveNow()}>
            {t('common.retry', 'Retry')}
          </Button>
        </div>
      ) : (
        <p role="status" aria-live="polite" className="min-h-5 text-13 text-muted-foreground">
          {status === 'saving'
            ? t('common.saving', 'Saving…')
            : status === 'saved'
              ? t('settings.travelPrefs.saved', { defaultValue: 'Saved.' })
              : ''}
        </p>
      )}
    </div>
  );
}
