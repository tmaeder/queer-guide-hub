import { DataTableBulkEditDialog } from '@/components/admin/data-table/DataTableBulkEditDialog';
import { ContentListPanel } from '@/components/cms/ContentListPanel';
import { hotelListConfig } from './organisationListConfigs';
import { FieldRenderer } from '@/components/cms/fields/FieldRenderer';
/**
 * Hotels registry in the Organisation workspace. The shared CMS list owns
 * presentation; existing hotel hooks own protected mutations.
 */
import { useRef, useState, useEffect, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ContentBullet } from '@/components/cms/ContentBullet';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAuth } from '@/hooks/useAuth';
import { createHotel, deleteHotel, regenerateSafetyNote, updateHotel } from '@/hooks/useHotels';
import { useAddressResolver } from '@/hooks/useAddressResolver';
import { LocationAutocomplete } from '@/components/ui/location-autocomplete';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Save, X, Building2, MapPin, Phone, Shield, Eye } from '@/components/icons';
import { toast } from 'sonner';
import { useNavigate } from 'react-router';
import { withPrivateEmail } from '@/lib/cms/privateEmail';
import { usePromoteToOrg } from '@/hooks/useBusinessSpine';
import { hotelLocationPatch, validPropertyPoint } from '@/lib/cms/hotelLocation';

const HOTEL_TYPES = [
  { value: 'hotel', label: 'Hotel' },
  { value: 'bnb', label: 'B&B' },
  { value: 'hostel', label: 'Hostel' },
  { value: 'guesthouse', label: 'Guesthouse' },
  { value: 'apartment', label: 'Apartment' },
  { value: 'resort', label: 'Resort' },
  { value: 'other', label: 'Other' },
];

interface HotelRow {
  id: string;
  name: string;
  description: string | null;
  hotel_type: string;
  address: string | null;
  city: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  booking_url: string | null;
  price_range: number | null;
  star_rating: number | null;
  queer_safety_notes: string | null;
  lgbtq_friendly: boolean;
  featured: boolean;
  verified: boolean;
  created_at: string;
}

const emptyForm = {
  name: '',
  description: '',
  hotel_type: 'hotel' as string,
  address: '',
  city: '',
  country: '',
  latitude: '',
  longitude: '',
  website: '',
  phone: '',
  email: '',
  booking_url: '',
  price_range: '',
  star_rating: '',
  queer_safety_notes: '',
  lgbtq_friendly: true,
  featured: false,
  verified: false,
};

function updatePropertyLocation(
  current: typeof emptyForm,
  patch: Record<string, unknown>,
  validated = false,
): typeof emptyForm {
  const updates = hotelLocationPatch(current, patch, validated);
  return {
    ...current,
    ...updates,
    latitude: 'latitude' in updates ? String(updates.latitude ?? '') : current.latitude,
    longitude: 'longitude' in updates ? String(updates.longitude ?? '') : current.longitude,
  };
}

const hotelSections = [
  ['Property', Building2],
  ['Location', MapPin],
  ['Booking & contact', Phone],
  ['Queer safety', Shield],
  ['Visibility', Eye],
] as const;

export function HotelsManager({
  onEditingChange,
}: {
  onEditingChange?: (editing: boolean) => void;
}) {
  const { user } = useAuth();
  const { resolveAddress } = useAddressResolver();
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState('Property');
  const [initial, setInitial] = useState(emptyForm);
  useEffect(() => {
    onEditingChange?.(editing);
    return () => onEditingChange?.(false);
  }, [editing, onEditingChange]);
  const [editingHotel, setEditingHotel] = useState<HotelRow | null>(null);
  const locationRequest = useRef(0);
  // Hotel rows arrive without `email` (not readable through the table). The stored
  // address is fetched for staff on edit; until it is known, an empty field must not
  // overwrite it on save.
  const loadedEmail = useRef<string | null>(null);
  const emailRequest = useRef(0);
  const [formData, setFormData] = useState(emptyForm);
  const [bulkRows, setBulkRows] = useState<Record<string, unknown>[]>([]);
  const [listVersion, setListVersion] = useState(0);
  const [regenBusy, setRegenBusy] = useState(false);
  const navigate = useNavigate();
  const promote = usePromoteToOrg();

  // Promote a hotel to (or open) its business-spine organization.
  const handlePromote = async (hotel: HotelRow) => {
    try {
      const orgId = await promote.mutateAsync({ entityType: 'hotel', entityId: hotel.id });
      toast.success(`${hotel.name} linked to business`);
      navigate(`/admin/content/organizations?edit=${orgId}`);
    } catch (e) {
      toast.error(`Error: ${(e as Error).message}`);
    }
  };

  // Recompose this hotel's safety note from its amenity signals (deterministic composer).
  const handleRegenerateSafety = async () => {
    if (!editingHotel) return;
    setRegenBusy(true);
    try {
      const note = await regenerateSafetyNote(editingHotel.id);
      setFormData((p) => ({ ...p, queer_safety_notes: note }));
      toast.success('Safety note regenerated from signals');
    } catch (e) {
      toast.error(`Error: ${(e as Error).message}`);
    } finally {
      setRegenBusy(false);
    }
  };

  const invalidateTable = () =>
    queryClient.invalidateQueries({ queryKey: ['admin-table', 'hotels'] });

  const resetForm = () => {
    locationRequest.current += 1;
    emailRequest.current += 1;
    loadedEmail.current = null;
    setInitial(emptyForm);
    setSection('Property');
    setFormData(emptyForm);
    setEditingHotel(null);
  };

  const handleEdit = (hotel: HotelRow) => {
    locationRequest.current += 1;
    setEditingHotel(hotel);
    const values = {
      name: hotel.name || '',
      description: hotel.description || '',
      hotel_type: hotel.hotel_type || 'hotel',
      address: hotel.address || '',
      city: hotel.city || '',
      country: hotel.country || '',
      latitude: hotel.latitude != null ? String(hotel.latitude) : '',
      longitude: hotel.longitude != null ? String(hotel.longitude) : '',
      website: hotel.website || '',
      phone: hotel.phone || '',
      email: hotel.email || '',
      booking_url: hotel.booking_url || '',
      price_range: hotel.price_range != null ? String(hotel.price_range) : '',
      star_rating: hotel.star_rating != null ? String(hotel.star_rating) : '',
      queer_safety_notes: hotel.queer_safety_notes || '',
      lgbtq_friendly: hotel.lgbtq_friendly ?? true,
      featured: hotel.featured ?? false,
      verified: hotel.verified ?? false,
    };
    setInitial(values);
    setFormData(values);
    setSection('Property');
    setEditing(true);
    loadedEmail.current = null;
    const request = ++emailRequest.current;
    void withPrivateEmail('hotels', { id: hotel.id }).then((row) => {
      if (request !== emailRequest.current || !('email' in row)) return;
      const stored = typeof row.email === 'string' ? row.email : '';
      loadedEmail.current = stored;
      setInitial((fields) => ({ ...fields, email: stored }));
      setFormData((p) => ({ ...p, email: p.email || stored }));
    });
  };

  const handleDelete = async (hotel: HotelRow) => {
    if (!confirm(`Delete "${hotel.name}"?`)) return;
    try {
      await deleteHotel(hotel.id);
      toast.success('Hotel deleted');
      setListVersion((v) => v + 1);
      invalidateTable();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!formData.name.trim()) {
      setSection('Property');
      toast.error('Name is required');
      return;
    }

    // A later geocoder reply must not repopulate the form during or after save.
    locationRequest.current += 1;
    const payload: Record<string, unknown> = {
      name: formData.name.trim(),
      description: formData.description.trim() || null,
      hotel_type: formData.hotel_type,
      address: formData.address.trim() || null,
      city: formData.city.trim() || null,
      country: formData.country.trim() || null,
      latitude: formData.latitude ? Number(formData.latitude) : null,
      longitude: formData.longitude ? Number(formData.longitude) : null,
      website: formData.website.trim() || null,
      phone: formData.phone.trim() || null,
      email: formData.email.trim() || null,
      booking_url: formData.booking_url.trim() || null,
      price_range: formData.price_range ? Number(formData.price_range) : null,
      star_rating: formData.star_rating ? Number(formData.star_rating) : null,
      queer_safety_notes: formData.queer_safety_notes.trim() || null,
      lgbtq_friendly: formData.lgbtq_friendly,
      featured: formData.featured,
      verified: formData.verified,
    };
    if (editingHotel && loadedEmail.current === null && !formData.email.trim())
      delete payload.email;
    if ((formData as Record<string, unknown>).city_id)
      payload.city_id = (formData as Record<string, unknown>).city_id;
    if ((formData as Record<string, unknown>).country_id)
      payload.country_id = (formData as Record<string, unknown>).country_id;

    setSaving(true);
    try {
      if (editingHotel) {
        const saved = await updateHotel(editingHotel.id, payload as Record<string, unknown>);
        if (saved.latitude !== payload.latitude || saved.longitude !== payload.longitude) {
          setFormData((p) => ({
            ...p,
            latitude: saved.latitude == null ? '' : String(saved.latitude),
            longitude: saved.longitude == null ? '' : String(saved.longitude),
          }));
          invalidateTable();
          toast.error(
            'The hotel was updated, but the requested map pin was not saved. Reload and review the location.',
          );
          return;
        }
        toast.success('Hotel updated');
      } else {
        payload.created_by = user?.id;
        await createHotel(payload as Record<string, unknown>);
        toast.success('Hotel created');
      }
      resetForm();
      setEditing(false);
      setListVersion((v) => v + 1);
      invalidateTable();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    const dirty = JSON.stringify(formData) !== JSON.stringify(initial);
    const close = () => {
      if (dirty && !window.confirm('You have unsaved changes. Are you sure you want to close?'))
        return;
      resetForm();
      setEditing(false);
    };
    return (
      <form
        onSubmit={handleSubmit}
        onInvalid={(event) => {
          if (!(event.target instanceof HTMLElement)) return;
          const group = event.target.closest('[data-section]')?.getAttribute('data-section');
          if (group) setSection(group);
        }}
      >
        <div className="relative flex flex-wrap items-center gap-4 rounded-t-container bg-card p-4 after:absolute after:inset-x-0 after:top-full after:h-[3px] after:bg-foreground">
          <ContentBullet id="hotels" size={38} />
          <div className="min-w-0 flex-1 pe-12 sm:pe-0">
            <p className="text-xs leading-tight text-muted-foreground">
              {editingHotel ? 'Hotel' : 'Hotel · Not saved yet'}
            </p>
            <h1 className="truncate font-sans text-title font-semibold text-foreground">
              {formData.name || 'New hotel'}
            </h1>
          </div>
          <div className="flex items-center justify-end gap-2 max-sm:basis-full">
            <Button
              size="sm"
              className="min-w-[80px] font-semibold normal-case"
              type="submit"
              disabled={!dirty || saving || regenBusy}
            >
              <Save size={16} />
              {saving ? 'Saving…' : 'Save'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="absolute end-2 top-4 h-10 w-10 p-0 text-muted-foreground hover:text-foreground sm:static"
              aria-label="Close editor"
              disabled={saving || regenBusy}
              onClick={close}
            >
              <X size={20} />
            </Button>
          </div>
        </div>
        <Tabs value={section} onValueChange={setSection} className="mt-4 rounded-container bg-card">
          <TabsList
            aria-label="Hotel sections"
            className="h-auto w-full flex-nowrap gap-1 overflow-x-auto sm:flex-wrap sm:overflow-visible"
          >
            {hotelSections.map(([label, Icon]) => (
              <TabsTrigger
                key={label}
                value={label}
                className="h-auto min-h-11 max-w-full whitespace-normal gap-1.5 px-2"
              >
                <Icon size={16} />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <HotelFormSection title="Property">
            <div className="flex flex-col gap-2">
              <Label htmlFor="hotel-name">Name *</Label>
              <Input
                id="hotel-name"
                value={formData.name}
                onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <FieldRenderer
                field={{
                  name: 'hotel-desc',
                  label: 'Description',
                  type: 'textarea',
                  group: 'basic',
                }}
                value={formData.description}
                onChange={(next) => setFormData((p) => ({ ...p, description: String(next ?? '') }))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Type</Label>
              <Select
                value={formData.hotel_type}
                onValueChange={(v) => setFormData((p) => ({ ...p, hotel_type: v }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HOTEL_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </HotelFormSection>
          <HotelFormSection title="Location">
            <LocationAutocomplete
              value={formData.address}
              requirePropertyAddress
              onChange={async (address, coordinates, components) => {
                const request = ++locationRequest.current;
                const validated =
                  !!coordinates && validPropertyPoint(coordinates.lat, coordinates.lng);
                const point =
                  validated && coordinates
                    ? { latitude: coordinates.lat, longitude: coordinates.lng }
                    : {};
                setFormData((p) =>
                  updatePropertyLocation(
                    p,
                    {
                      address,
                      ...point,
                      ...(components?.city ? { city: components.city } : {}),
                      ...(components?.country ? { country: components.country } : {}),
                    },
                    validated,
                  ),
                );
                if (components?.country) {
                  const resolved = await resolveAddress(
                    components.city,
                    components.country,
                    validated ? coordinates?.lat : undefined,
                    validated ? coordinates?.lng : undefined,
                  );
                  if (resolved && request === locationRequest.current) {
                    setFormData((p) =>
                      updatePropertyLocation(
                        p,
                        {
                          ...(resolved.city_name ? { city: resolved.city_name } : {}),
                          ...(resolved.country_name ? { country: resolved.country_name } : {}),
                          city_id: resolved.city_id || '',
                          country_id: resolved.country_id || '',
                          ...point,
                        },
                        validated,
                      ),
                    );
                  }
                }
              }}
              placeholder="Search for hotel address..."
              label="Address"
            />
            <p className="text-xs text-muted-foreground">
              Changing the address or locality clears the old map pin until a property is selected.
            </p>
            <div className="flex gap-4">
              <div className="flex flex-col gap-2 flex-1">
                <Label htmlFor="hotel-city">City</Label>
                <Input
                  id="hotel-city"
                  value={formData.city}
                  onChange={(e) => {
                    locationRequest.current += 1;
                    setFormData((p) => updatePropertyLocation(p, { city: e.target.value }));
                  }}
                />
              </div>
              <div className="flex flex-col gap-2 flex-1">
                <Label htmlFor="hotel-country">Country</Label>
                <Input
                  id="hotel-country"
                  value={formData.country}
                  onChange={(e) => {
                    locationRequest.current += 1;
                    setFormData((p) => updatePropertyLocation(p, { country: e.target.value }));
                  }}
                />
              </div>
            </div>
          </HotelFormSection>
          <HotelFormSection title="Booking & contact">
            <div className="flex flex-col gap-2">
              <Label htmlFor="hotel-website">Website</Label>
              <Input
                id="hotel-website"
                value={formData.website}
                onChange={(e) => setFormData((p) => ({ ...p, website: e.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="hotel-booking">Booking URL</Label>
              <Input
                id="hotel-booking"
                value={formData.booking_url}
                onChange={(e) => setFormData((p) => ({ ...p, booking_url: e.target.value }))}
              />
            </div>
            <div className="flex gap-4">
              <div className="flex flex-col gap-2 flex-1">
                <Label htmlFor="hotel-phone">Phone</Label>
                <Input
                  id="hotel-phone"
                  value={formData.phone}
                  onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
                />
              </div>
              <div className="flex flex-col gap-2 flex-1">
                <Label htmlFor="hotel-email">Email</Label>
                <Input
                  id="hotel-email"
                  value={formData.email}
                  onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
                />
              </div>
            </div>
            <div className="flex gap-4">
              <div className="flex flex-col gap-2 flex-1">
                <Label htmlFor="hotel-stars">Star Rating</Label>
                <Input
                  id="hotel-stars"
                  type="number"
                  min={1}
                  max={5}
                  step={0.5}
                  value={formData.star_rating}
                  onChange={(e) => setFormData((p) => ({ ...p, star_rating: e.target.value }))}
                />
              </div>
              <div className="flex flex-col gap-2 flex-1">
                <Label htmlFor="hotel-price">Price Range (1-4)</Label>
                <Input
                  id="hotel-price"
                  type="number"
                  min={1}
                  max={4}
                  value={formData.price_range}
                  onChange={(e) => setFormData((p) => ({ ...p, price_range: e.target.value }))}
                />
              </div>
            </div>
          </HotelFormSection>
          <HotelFormSection title="Queer safety">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="hotel-safety">Queer Safety Notes</Label>
                {editingHotel && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={regenBusy}
                    onClick={handleRegenerateSafety}
                  >
                    <RefreshCw size={13} className="mr-1" /> Regenerate from signals
                  </Button>
                )}
              </div>
              <Textarea
                id="hotel-safety"
                value={formData.queer_safety_notes}
                onChange={(e) => setFormData((p) => ({ ...p, queer_safety_notes: e.target.value }))}
                rows={2}
              />
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="hotel-lgbtq"
                checked={formData.lgbtq_friendly}
                onCheckedChange={(c) => setFormData((p) => ({ ...p, lgbtq_friendly: c }))}
              />
              <Label htmlFor="hotel-lgbtq">LGBTQ+ Friendly</Label>
            </div>
          </HotelFormSection>
          <HotelFormSection title="Visibility">
            <div className="flex gap-4 flex-wrap">
              <div className="flex items-center gap-2">
                <Switch
                  id="hotel-featured"
                  checked={formData.featured}
                  onCheckedChange={(c) => setFormData((p) => ({ ...p, featured: c }))}
                />
                <Label htmlFor="hotel-featured">Featured</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id="hotel-verified"
                  checked={formData.verified}
                  onCheckedChange={(c) => setFormData((p) => ({ ...p, verified: c }))}
                />
                <Label htmlFor="hotel-verified">Verified</Label>
              </div>
            </div>
          </HotelFormSection>
        </Tabs>
      </form>
    );
  }

  return (
    <>
      <DataTableBulkEditDialog
        open={bulkRows.length > 0}
        onOpenChange={(open) => {
          if (!open) setBulkRows([]);
        }}
        selectedIds={new Set(bulkRows.map((row) => String(row.id)))}
        tableName="hotels"
        onSuccess={() => {
          setBulkRows([]);
          setListVersion((v) => v + 1);
        }}
        fields={[
          {
            key: 'hotel_type',
            label: 'Hotel type',
            type: 'select',
            column: 'hotel_type',
            options: HOTEL_TYPES,
          },
          { key: 'featured', label: 'Featured', type: 'boolean', column: 'featured' },
          { key: 'verified', label: 'Verified', type: 'boolean', column: 'verified' },
          {
            key: 'lgbtq_friendly',
            label: 'LGBTQ+ friendly',
            type: 'boolean',
            column: 'lgbtq_friendly',
          },
        ]}
      />
      <ContentListPanel
        contentTypeId={hotelListConfig.id}
        configOverride={hotelListConfig}
        workspace
        operational
        hideHeader
        refreshKey={listVersion}
        selectionTools={(rows) => (
          <Button variant="outline" size="sm" onClick={() => setBulkRows(rows)}>
            Edit selected hotels
          </Button>
        )}
        onCreate={() => {
          resetForm();
          setEditing(true);
        }}
        onEditRow={(row) => handleEdit(row as unknown as HotelRow)}
        rowActions={(row, refresh) => [
          { label: 'Link to Organisation', run: () => handlePromote(row as unknown as HotelRow) },
          {
            label: 'Delete…',
            destructive: true,
            run: async () => {
              await handleDelete(row as unknown as HotelRow);
              refresh();
            },
          },
        ]}
      />
    </>
  );
}

/** Names the task a block of hotel fields belongs to, like the CMS editor's tabs. */
function HotelFormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <TabsContent
      value={title}
      forceMount
      data-section={title}
      className="mt-0 flex flex-col gap-4 p-4 sm:p-6 data-[state=inactive]:hidden"
    >
      {children}
    </TabsContent>
  );
}
