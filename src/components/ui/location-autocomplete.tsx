import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { MapPin, Check, Navigation } from '@/components/icons';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { isPropertyGeocode } from '@/lib/cms/hotelLocation';

interface LocationSuggestion {
  id: string;
  place_name: string;
  center: [number, number];
  context?: Array<{ id: string; text: string }>;
  properties?: Record<string, unknown>;
}

export interface AddressComponents {
  city?: string;
  state?: string;
  country?: string;
  postcode?: string;
  street?: string;
  housenumber?: string;
}

interface LocationAutocompleteProps {
  value: string;
  onChange: (
    address: string,
    coordinates?: { lat: number; lng: number },
    components?: AddressComponents,
  ) => void;
  onValidation?: (isValid: boolean) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  label?: string;
  /** Only explicit property/address choices; never use current device location or city centroids. */
  requirePropertyAddress?: boolean;
}

export function LocationAutocomplete({
  value,
  onChange,
  onValidation,
  placeholder = 'Search for an address...',
  required = false,
  disabled = false,
  label = 'Address',
  requirePropertyAddress = false,
}: LocationAutocompleteProps) {
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [isValidated, setIsValidated] = useState(false);
  const [inputValue, setInputValue] = useState(value);
  const controlledPropertyAddress = requirePropertyAddress ? value : null;
  const [previousValue, setPreviousValue] = useState(controlledPropertyAddress);
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<NodeJS.Timeout>();
  const addressRef = useRef(value);
  const requestVersion = useRef(0);

  // A controlled hotel's address can be reset by its editor while a lookup
  // is in flight. Adjust the associated UI state during the render that sees
  // the changed prop, rather than setting additional state from an effect.
  if (previousValue !== controlledPropertyAddress) {
    setPreviousValue(controlledPropertyAddress);
    if (requirePropertyAddress && inputValue !== value) {
      setInputValue(value);
      setIsValidated(false);
      setSuggestions([]);
      setShowSuggestions(false);
      setSelectedIndex(-1);
      setIsLoading(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    setInputValue(value);
  }, [value]);

  useLayoutEffect(() => {
    if (requirePropertyAddress && addressRef.current !== value) {
      addressRef.current = value;
      requestVersion.current += 1;
    }
  }, [value, requirePropertyAddress]);

  const searchAddresses = async (query: string) => {
    if (requirePropertyAddress && query !== addressRef.current) return;
    const version = ++requestVersion.current;
    const obsolete = () => requirePropertyAddress && version !== requestVersion.current;
    if (query.length < 3) {
      setSuggestions([]);
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('mapbox-geocoding', {
        body: {
          query,
          types: ['address', 'poi'],
        },
      });

      if (obsolete()) return;
      if (error) throw error;

      const features: LocationSuggestion[] = data.features || [];
      setSuggestions(requirePropertyAddress ? features.filter(isPropertyGeocode) : features);
      setShowSuggestions(true);
    } catch (error: unknown) {
      if (obsolete()) return;
      console.error('Geocoding error:', error);

      toast({
        title: 'Search Error',
        description: 'Failed to search addresses. Please try again.',
        variant: 'destructive',
      });

      setSuggestions([]);
      setShowSuggestions(false);
    } finally {
      if (!obsolete()) setIsLoading(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;

    const newValue = e.target.value;
    if (requirePropertyAddress) {
      addressRef.current = newValue;
      requestVersion.current += 1;
      setSuggestions([]);
      setShowSuggestions(false);
      setIsLoading(false);
    }
    setInputValue(newValue);
    setIsValidated(false);
    setSelectedIndex(-1);

    if (newValue !== value) {
      onChange(newValue);
      onValidation?.(false);
    }

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    timeoutRef.current = setTimeout(() => {
      searchAddresses(newValue);
    }, 300);
  };

  const extractComponents = (suggestion: LocationSuggestion): AddressComponents => {
    const props = suggestion.properties || {};
    const components: AddressComponents = {};
    if (typeof props.city === 'string') components.city = props.city;
    if (typeof props.state === 'string') components.state = props.state;
    if (typeof props.country === 'string') components.country = props.country;
    if (typeof props.postcode === 'string') components.postcode = props.postcode;
    if (typeof props.street === 'string') components.street = props.street;
    if (typeof props.housenumber === 'string') components.housenumber = props.housenumber;
    // Fallback: extract from context array if properties are missing
    // Mapbox context IDs have format "place.12345", "region.67890", etc.
    if (!components.city || !components.country) {
      for (const ctx of suggestion.context || []) {
        const ctxType = ctx.id.split('.')[0];
        if (ctxType === 'place' && !components.city) components.city = ctx.text;
        if (ctxType === 'region' && !components.state) components.state = ctx.text;
        if (ctxType === 'country' && !components.country) components.country = ctx.text;
        if (ctxType === 'postcode' && !components.postcode) components.postcode = ctx.text;
      }
    }
    return components;
  };

  const handleSuggestionSelect = (suggestion: LocationSuggestion) => {
    if (requirePropertyAddress) {
      if (!isPropertyGeocode(suggestion)) return;
      addressRef.current = suggestion.place_name;
      requestVersion.current += 1;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setIsLoading(false);
    }
    const coordinates = {
      lat: suggestion.center[1],
      lng: suggestion.center[0],
    };
    const components = extractComponents(suggestion);

    setInputValue(suggestion.place_name);
    onChange(suggestion.place_name, coordinates, components);
    setIsValidated(true);
    setShowSuggestions(false);
    onValidation?.(true);

    toast({
      title: 'Address Selected',
      description: 'Location has been validated and coordinates updated.',
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showSuggestions || suggestions.length === 0) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
        break;
      case 'Enter':
        e.preventDefault();
        if (selectedIndex >= 0) {
          handleSuggestionSelect(suggestions[selectedIndex]);
        }
        break;
      case 'Escape':
        setShowSuggestions(false);
        setSelectedIndex(-1);
        break;
    }
  };

  const validateCurrentAddress = async () => {
    if (!inputValue.trim()) return;
    if (requirePropertyAddress && timeoutRef.current) clearTimeout(timeoutRef.current);
    const version = ++requestVersion.current;
    const obsolete = () => requirePropertyAddress && version !== requestVersion.current;

    setIsLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('mapbox-geocoding', {
        body: {
          query: inputValue,
          types: ['address'],
        },
      });

      if (obsolete()) return;
      if (error) throw error;

      if (requirePropertyAddress) {
        // Photon does not honor the Mapbox 'types' filter. Even a precise
        // returned property need not be the intended one, so require an
        // explicit choice instead of silently accepting the first match.
        const features: LocationSuggestion[] = data.features || [];
        const properties = features.filter(isPropertyGeocode);
        setSuggestions(properties);
        setShowSuggestions(properties.length > 0);
        setIsValidated(false);
        onValidation?.(false);
        if (properties.length === 0)
          toast({
            title: 'No property match',
            description:
              'No exact property or street address was found. The map pin remains unvalidated.',
            variant: 'destructive',
          });
        return;
      }

      if (data.features && data.features.length > 0) {
        const firstResult = data.features[0] as LocationSuggestion;
        const coordinates = {
          lat: firstResult.center[1],
          lng: firstResult.center[0],
        };
        const components = extractComponents(firstResult);

        onChange(firstResult.place_name, coordinates, components);
        setInputValue(firstResult.place_name);
        setIsValidated(true);
        onValidation?.(true);

        toast({
          title: 'Address Validated',
          description: 'Address has been validated and coordinates updated.',
        });
      } else {
        setIsValidated(false);
        onValidation?.(false);
        toast({
          title: 'Invalid Address',
          description: 'Could not validate this address. Please check and try again.',
          variant: 'destructive',
        });
      }
    } catch (error) {
      if (obsolete()) return;
      console.error('Validation error:', error);
      toast({
        title: 'Validation Error',
        description: 'Failed to validate address. Please try again.',
        variant: 'destructive',
      });
    } finally {
      if (!obsolete()) setIsLoading(false);
    }
  };

  const detectLocation = async () => {
    if (requirePropertyAddress) return;
    if (!navigator.geolocation) {
      toast({
        title: 'Location Error',
        description: 'Geolocation is not supported by this browser.',
        variant: 'destructive',
      });
      return;
    }

    setIsDetectingLocation(true);

    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 300000,
        });
      });

      const { latitude, longitude } = position.coords;

      const { data, error } = await supabase.functions.invoke('mapbox-geocoding', {
        body: {
          query: `${longitude},${latitude}`,
          isReverseGeocode: true,
        },
      });

      if (error) throw error;

      if (data.features && data.features.length > 0) {
        const location = data.features[0] as LocationSuggestion;
        const coordinates = {
          lat: latitude,
          lng: longitude,
        };
        const components = extractComponents(location);

        setInputValue(location.place_name);
        onChange(location.place_name, coordinates, components);
        setIsValidated(true);
        onValidation?.(true);

        toast({
          title: 'Location Detected',
          description: 'Your current location has been detected and validated.',
        });
      }
    } catch (error) {
      console.error('Error detecting location:', error);
      toast({
        title: 'Location Error',
        description: 'Failed to detect your location. Please try again or enter manually.',
        variant: 'destructive',
      });
    } finally {
      setIsDetectingLocation(false);
    }
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        inputRef.current &&
        !inputRef.current.contains(event.target as Node) &&
        suggestionsRef.current &&
        !suggestionsRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  return (
    <div style={{ flexDirection: 'column' }} className="relative flex gap-2">
      {label && (
        <Label htmlFor="address">
          {label} {required && '*'}
        </Label>
      )}
      <div className="flex gap-2">
        <div style={{ flex: 1 }} className="relative">
          <Input
            ref={inputRef}
            id="address"
            value={inputValue}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            required={required}
            disabled={disabled}
            style={{
              paddingRight: 80,
              ...(isValidated ? { borderColor: 'hsl(var(--foreground))' } : {}),
            }}
          />
          <div
            style={{ right: 8, top: '50%', transform: 'translateY(-50%)', alignItems: 'center' }}
            className="absolute flex gap-1"
          >
            {isValidated && <Check size={16} className="text-foreground" />}
            {isLoading && <TrackLoader size={12} />}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={validateCurrentAddress}
              disabled={disabled || isLoading || !inputValue.trim()}
              style={{ height: 24, padding: '0 8px' }}
              title="Validate address"
            >
              <MapPin size={12} />
            </Button>
          </div>
        </div>

        {!requirePropertyAddress && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={detectLocation}
            disabled={disabled || isDetectingLocation}
            title="Detect my location"
          >
            {isDetectingLocation ? <TrackLoader size={16} /> : <Navigation size={16} />}
          </Button>
        )}
      </div>

      {!disabled && showSuggestions && suggestions.length > 0 && (
        <div
          ref={suggestionsRef}
          style={{
            zIndex: 50,
            width: '100%',
            top: '100%',
            backgroundColor: 'hsl(var(--background))',
            maxHeight: 240,
            overflowY: 'auto',
          }}
          className="absolute mt-1"
        >
          {suggestions.map((suggestion, index) => (
            <button
              key={suggestion.id}
              type="button"
              style={{
                width: '100%',
                padding: '8px 12px',
                border: 'none',
                background: index === selectedIndex ? 'hsl(var(--accent))' : 'transparent',
              }}
              className="text-left cursor-pointer block"
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.backgroundColor = 'hsl(var(--accent))';
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.backgroundColor =
                  index === selectedIndex ? 'hsl(var(--accent))' : 'transparent';
              }}
              onClick={() => handleSuggestionSelect(suggestion)}
            >
              <div style={{ alignItems: 'flex-start' }} className="flex gap-2">
                <MapPin size={16} className="text-muted-foreground mt-0.5 shrink-0" />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{ textOverflow: 'ellipsis' }}
                    className="text-sm font-medium overflow-hidden whitespace-nowrap"
                  >
                    {suggestion.place_name}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
