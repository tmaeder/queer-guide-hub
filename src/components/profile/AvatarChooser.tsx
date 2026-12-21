import { uploadImageToR2 } from '@/lib/uploadImageToR2';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TrackLoader } from '@/components/transit/TrackLoader';
import Cropper from 'react-easy-crop';
import { BigHead } from '@bigheads/core';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Camera, Upload, Globe, Palette, RefreshCw, RotateCw } from '@/components/icons';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { AvatarDisplay } from '@/components/profile/AvatarDisplay';
import type { AvatarConfig } from '@/components/profile/avatarConfig';
import {
  cropToAvatarBlob,
  MAX_SOURCE_BYTES,
  preparePhotoFile,
  type PixelCrop,
} from '@/lib/imageCrop';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { toR2ImageUrl } from '@/utils/imageHost';

const RESOLVE_ENDPOINT = 'https://img.queer.guide/avatar/resolve';

// Handle-based sources by default; gravatar resolves from an email and sits
// behind an explicit extra confirm (the identifier reaches unavatar.io from
// our proxy — never from the browser).
const IMPORT_SOURCES = ['github', 'x', 'instagram', 'telegram', 'gravatar'] as const;

// Six curated bases — the "style" choice. Skin tone, hair color and accessory
// are picked separately; everything else comes from the base.
const STYLE_PRESETS: Array<Partial<AvatarConfig>> = [
  {
    hair: 'short',
    clothing: 'shirt',
    clothingColor: 'black',
    eyes: 'normal',
    eyebrows: 'raised',
    mouth: 'grin',
    body: 'chest',
    lipColor: 'red',
    lashes: false,
  },
  {
    hair: 'long',
    clothing: 'dress',
    clothingColor: 'red',
    eyes: 'happy',
    eyebrows: 'raised',
    mouth: 'openSmile',
    body: 'breasts',
    lipColor: 'pink',
    lashes: true,
  },
  {
    hair: 'buzz',
    clothing: 'tankTop',
    clothingColor: 'white',
    eyes: 'content',
    eyebrows: 'serious',
    mouth: 'serious',
    body: 'chest',
    lipColor: 'purple',
    lashes: false,
  },
  {
    hair: 'bob',
    clothing: 'vneck',
    clothingColor: 'green',
    eyes: 'wink',
    eyebrows: 'raised',
    mouth: 'lips',
    body: 'breasts',
    lipColor: 'red',
    lashes: true,
  },
  {
    hair: 'afro',
    clothing: 'dressShirt',
    clothingColor: 'blue',
    eyes: 'happy',
    eyebrows: 'raised',
    mouth: 'openSmile',
    body: 'chest',
    lipColor: 'pink',
    lashes: false,
  },
  {
    hair: 'bun',
    clothing: 'shirt',
    clothingColor: 'white',
    eyes: 'content',
    eyebrows: 'serious',
    mouth: 'grin',
    body: 'chest',
    lipColor: 'purple',
    lashes: true,
  },
];

const SKIN_TONES: AvatarConfig['skinTone'][] = ['light', 'yellow', 'brown', 'red', 'dark', 'black'];
const HAIR_COLORS: AvatarConfig['hairColor'][] = [
  'black',
  'brown',
  'blonde',
  'orange',
  'pink',
  'blue',
  'white',
];
const ACCESSORIES: AvatarConfig['accessory'][] = ['none', 'roundGlasses', 'tinyGlasses', 'shades'];

const NEUTRAL_BASE: AvatarConfig = {
  accessory: 'none',
  body: 'chest',
  clothing: 'shirt',
  clothingColor: 'black',
  eyebrows: 'raised',
  eyes: 'normal',
  facialHair: 'none',
  graphic: 'none',
  hair: 'short',
  hairColor: 'black',
  hat: 'none',
  hatColor: 'white',
  lashes: false,
  lipColor: 'red',
  mask: false,
  mouth: 'grin',
  skinTone: 'light',
  circleColor: 'blue',
};

function buildConfig(
  styleIdx: number,
  skin: AvatarConfig['skinTone'],
  hairColor: AvatarConfig['hairColor'],
  accessory: AvatarConfig['accessory'],
): AvatarConfig {
  return { ...NEUTRAL_BASE, ...STYLE_PRESETS[styleIdx], skinTone: skin, hairColor, accessory };
}

export interface AvatarSaveData {
  avatarUrl: string | null;
  avatarConfig: AvatarConfig | null;
  avatarType: 'upload' | 'builder' | 'unavatar';
}

interface AvatarChooserProps {
  email: string;
  currentUrl?: string | null;
  currentConfig?: AvatarConfig | null;
  openCurrentPhotoKey?: string;
  /** Persist the chosen avatar (parent owns the profile write). */
  onSave: (data: AvatarSaveData) => Promise<void | boolean> | void | boolean;
}

export function AvatarChooser({
  email,
  currentUrl,
  currentConfig,
  openCurrentPhotoKey,
  onSave,
}: AvatarChooserProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState('upload');

  const sourceLabels: Record<(typeof IMPORT_SOURCES)[number], string> = {
    github: 'GitHub',
    x: 'X / Twitter',
    instagram: 'Instagram',
    telegram: 'Telegram',
    gravatar: t('settings.avatar.import.gravatar', { defaultValue: 'Gravatar (email)' }),
  };
  const accessoryLabels: Record<string, string> = {
    none: t('settings.avatar.accessory.none', { defaultValue: 'None' }),
    roundGlasses: t('settings.avatar.accessory.glasses', { defaultValue: 'Glasses' }),
    tinyGlasses: t('settings.avatar.accessory.reading', { defaultValue: 'Reading' }),
    shades: t('settings.avatar.accessory.shades', { defaultValue: 'Shades' }),
  };
  const skinLabels: Record<string, string> = {
    light: t('settings.avatar.skin.light', { defaultValue: 'light' }),
    yellow: t('settings.avatar.skin.yellow', { defaultValue: 'yellow' }),
    brown: t('settings.avatar.skin.brown', { defaultValue: 'brown' }),
    red: t('settings.avatar.skin.red', { defaultValue: 'red' }),
    dark: t('settings.avatar.skin.dark', { defaultValue: 'dark' }),
    black: t('settings.avatar.skin.black', { defaultValue: 'black' }),
  };
  const hairLabels: Record<string, string> = {
    black: t('settings.avatar.hair.black', { defaultValue: 'black' }),
    brown: t('settings.avatar.hair.brown', { defaultValue: 'brown' }),
    blonde: t('settings.avatar.hair.blonde', { defaultValue: 'blonde' }),
    orange: t('settings.avatar.hair.orange', { defaultValue: 'orange' }),
    pink: t('settings.avatar.hair.pink', { defaultValue: 'pink' }),
    blue: t('settings.avatar.hair.blue', { defaultValue: 'blue' }),
    white: t('settings.avatar.hair.white', { defaultValue: 'white' }),
  };

  // ---- Upload state
  const photoRequest = useRef<AbortController | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [cropPixels, setCropPixels] = useState<PixelCrop | null>(null);
  // On-device check (src/lib/photoCheck.ts): an explicit-looking photo gets a
  // warning the member can override. Reset whenever a new photo is chosen.
  const [explicitWarning, setExplicitWarning] = useState(false);

  useEffect(() => {
    return () => {
      if (cropSrc) URL.revokeObjectURL(cropSrc);
    };
  }, [cropSrc]);

  useEffect(() => () => photoRequest.current?.abort(), []);

  const resetCrop = () => {
    setCropPixels(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
  };

  // ---- Import state
  const [source, setSource] = useState<string>('github');
  const [identifier, setIdentifier] = useState('');
  const [emailConfirmed, setEmailConfirmed] = useState(false);
  const [importPreview, setImportPreview] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // ---- Builder state
  const [styleIdx, setStyleIdx] = useState(0);
  const [skin, setSkin] = useState<AvatarConfig['skinTone']>(currentConfig?.skinTone ?? 'light');
  const [hairColor, setHairColor] = useState<AvatarConfig['hairColor']>(
    currentConfig?.hairColor ?? 'black',
  );
  const [accessory, setAccessory] = useState<AvatarConfig['accessory']>('none');

  const builderConfig = useMemo(
    () => buildConfig(styleIdx, skin, hairColor, accessory),
    [styleIdx, skin, hairColor, accessory],
  );

  const fail = (description: string) =>
    toast({
      title: t('settings.avatar.notSaved', { defaultValue: 'Avatar not saved' }),
      description,
      variant: 'destructive',
    });

  // ---------- Upload path ----------
  const editCurrentPhoto = async () => {
    if (!currentUrl || busy) return;
    setActiveTab('upload');
    if (cropSrc) return;
    const controller = new AbortController();
    photoRequest.current = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
    setBusy(true);
    try {
      const response = await fetch(toR2ImageUrl(currentUrl), {
        signal,
        credentials: 'omit',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('Image unavailable');
      const blob = await response.blob();
      if (signal.aborted) return;
      if (!blob.type.startsWith('image/')) throw new Error('Not an image');
      if (blob.size > MAX_SOURCE_BYTES) {
        fail(t('settings.avatar.tooLarge', { defaultValue: 'Image too large (max 15 MB).' }));
        return;
      }
      setCropSrc(URL.createObjectURL(blob));
      setExplicitWarning(false);
      resetCrop();
    } catch {
      if (!controller.signal.aborted) {
        fail(
          t('settings.avatar.upload.loadFailed', {
            defaultValue: "Couldn't load current photo. Try again.",
          }),
        );
      }
    } finally {
      photoRequest.current = null;
      setBusy(false);
    }
  };

  const openCurrentPhoto = useEffectEvent(editCurrentPhoto);
  useEffect(() => {
    if (!openCurrentPhotoKey || !currentUrl) return;
    let active = true;
    queueMicrotask(() => {
      if (active) void openCurrentPhoto();
    });
    return () => {
      active = false;
    };
  }, [openCurrentPhotoKey, currentUrl]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_SOURCE_BYTES)
      return fail(t('settings.avatar.tooLarge', { defaultValue: 'Image too large (max 15 MB).' }));
    setBusy(true);
    try {
      const imageFile = await preparePhotoFile(file);
      if (!imageFile.type.startsWith('image/'))
        return fail(t('settings.avatar.notImage', { defaultValue: 'That file is not an image.' }));
      setCropSrc(URL.createObjectURL(imageFile));
      setExplicitWarning(false);
      resetCrop();
      // Warm the model while they crop, so Save is not the first download.
      void import('@/lib/photoCheck').then((m) => m.preloadPhotoCheck()).catch(() => {});
    } catch {
      fail(
        t('submission.errors.unreadableFile', {
          defaultValue: "We couldn't read this file. It may be corrupted. Try a different file.",
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  const saveCrop = async (acceptExplicit = false) => {
    if (!cropSrc || !cropPixels || !user) return;
    setBusy(true);
    try {
      const blob = await cropToAvatarBlob(cropSrc, cropPixels, rotation);
      if (!acceptExplicit) {
        // A failed check (old browser, no WebGL, model load error) must not
        // block an upload: it is advice, not enforcement.
        const check = await import('@/lib/photoCheck')
          .then((m) => m.checkPhoto(blob))
          .catch(() => null);
        if (check?.explicit) {
          setExplicitWarning(true);
          return;
        }
      }
      setExplicitWarning(false);
      const publicUrl = await uploadImageToR2(blob, 'avatars');
      const saved = await onSave({
        avatarUrl: publicUrl,
        avatarConfig: null,
        avatarType: 'upload',
      });
      if (saved === false) return;
      setCropSrc(null);
    } catch (err) {
      fail(
        err instanceof Error
          ? err.message
          : t('settings.avatar.uploadFailed', {
              defaultValue: 'Upload failed. Your previous avatar is untouched.',
            }),
      );
    } finally {
      setBusy(false);
    }
  };

  // ---------- Import path ----------
  const resolveImport = async () => {
    setImportError(null);
    setImportPreview(null);
    setBusy(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session)
        throw new Error(
          t('settings.avatar.import.signIn', {
            defaultValue: 'Sign in again to import an avatar.',
          }),
        );
      const res = await fetch(RESOLVE_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ source, identifier: identifier.trim() }),
        // The worker proxies a third-party lookup and mirrors to R2.
        signal: AbortSignal.timeout(20_000),
      });
      const body = (await res.json()) as { url?: string; error?: string };
      if (res.status === 404) {
        setImportError(
          t('settings.avatar.import.notFound', { defaultValue: 'No image found for that handle.' }),
        );
        return;
      }
      if (!res.ok || !body.url) {
        setImportError(
          t('settings.avatar.import.failed', { defaultValue: 'Lookup failed. Try again.' }),
        );
        return;
      }
      setImportPreview(body.url);
    } catch (err) {
      setImportError(
        err instanceof Error && err.name === 'TimeoutError'
          ? t('settings.avatar.import.timeout', { defaultValue: 'Lookup timed out. Try again.' })
          : err instanceof Error
            ? err.message
            : t('settings.avatar.import.failed', { defaultValue: 'Lookup failed. Try again.' }),
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = async () => {
    if (!importPreview) return;
    setBusy(true);
    try {
      await onSave({ avatarUrl: importPreview, avatarConfig: null, avatarType: 'unavatar' });
      setImportPreview(null);
      setIdentifier('');
    } finally {
      setBusy(false);
    }
  };

  // ---------- Builder path ----------
  const saveBuilder = async () => {
    setBusy(true);
    try {
      await onSave({ avatarUrl: null, avatarConfig: builderConfig, avatarType: 'builder' });
    } finally {
      setBusy(false);
    }
  };

  const needsEmailConfirm = source === 'gravatar';
  const avatar = (
    <AvatarDisplay
      avatarUrl={currentUrl ?? undefined}
      avatarConfig={currentConfig ?? undefined}
      email={email}
      size="lg"
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-center">
        {currentUrl ? (
          <button
            type="button"
            onClick={editCurrentPhoto}
            disabled={busy}
            aria-label={t('settings.avatar.upload.editCurrent', {
              defaultValue: 'Edit current photo',
            })}
            className="group relative block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {avatar}
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 flex size-6 items-center justify-center rounded-full bg-foreground text-background ring-2 ring-card transition-transform group-hover:scale-110"
            >
              {busy ? <TrackLoader size={14} /> : <Camera size={14} />}
            </span>
          </button>
        ) : (
          avatar
        )}
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="@container w-full">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="upload" className="min-w-0 gap-1.5 px-2">
            <Upload size={16} className="hidden shrink-0 @[18rem]:block" />
            <span className="truncate">
              {t('settings.avatar.tabs.upload', { defaultValue: 'Upload' })}
            </span>
          </TabsTrigger>
          <TabsTrigger value="import" className="min-w-0 gap-1.5 px-2">
            <Globe size={16} className="hidden shrink-0 @[18rem]:block" />
            <span className="truncate">
              {t('settings.avatar.tabs.import', { defaultValue: 'Import' })}
            </span>
          </TabsTrigger>
          <TabsTrigger value="create" className="min-w-0 gap-1.5 px-2">
            <Palette size={16} className="hidden shrink-0 @[18rem]:block" />
            <span className="truncate">
              {t('settings.avatar.tabs.create', { defaultValue: 'Create' })}
            </span>
          </TabsTrigger>
        </TabsList>

        {/* ---------- Upload ---------- */}
        <TabsContent value="upload" className="mt-4 flex flex-col gap-4">
          {/* The dropzone takes `border-input`, NOT `border-muted-foreground`: an
              UNLAYERED de-caging rule in index.css forces
              `border-color: transparent !important` on everything carrying
              `border`, and its only exceptions are `border-input`,
              `border-track-ring` and `.transit-marker`. Measured on prod,
              `border border-dashed border-muted-foreground` computes to 1px
              rgba(0,0,0,0) — a width with nothing to see. A dropzone wrapping a
              file input is a form control, which is the sanctioned
              `border-input` case (4.29:1 on the page, 4.67:1 on a card). */}
          {!cropSrc ? (
            <label className="relative flex flex-col items-center justify-center w-full h-32 border border-dashed border-input rounded-element cursor-pointer transition-colors hover:bg-muted">
              <Upload size={32} className="mb-2 text-muted-foreground" />
              <p className="text-sm">
                <span className="font-semibold">
                  {t('settings.avatar.upload.choose', { defaultValue: 'Choose a photo' })}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {t('settings.avatar.upload.hint', {
                  defaultValue: 'Cropped on your device, uploaded as a small square',
                })}
              </p>
              {/* Covers the label and stays tappable rather than `display:none`: iOS
                  Safari does not reliably forward a label tap to a hidden file input,
                  and this is the one file input in the app with no ref.click() behind
                  it. Reported as "Profilbild nicht uploadbar" from iPhone Safari. */}
              <input
                type="file"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                accept="image/*"
                onChange={handleFileSelect}
                disabled={busy}
              />
            </label>
          ) : (
            <div className="flex flex-col gap-4">
              <div
                className={cn(
                  'relative w-full h-64 bg-muted rounded-element overflow-hidden',
                  busy && 'pointer-events-none',
                )}
                aria-busy={busy}
              >
                <Cropper
                  key={cropSrc}
                  image={cropSrc}
                  rotation={rotation}
                  maxZoom={4}
                  showGrid={false}
                  crop={crop}
                  zoom={zoom}
                  aspect={1}
                  cropShape="round"
                  onCropChange={setCrop}
                  onZoomChange={(value) => {
                    if (value === zoom) return;
                    setCropPixels(null);
                    setZoom(value);
                  }}
                  mediaProps={{
                    onError: () => {
                      setCropSrc(null);
                      fail(
                        t('submission.errors.unreadableFile', {
                          defaultValue:
                            "We couldn't read this file. It may be corrupted. Try a different file.",
                        }),
                      );
                    },
                  }}
                  onCropAreaChange={(_area, pixels) => setCropPixels(pixels)}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {t('settings.avatar.upload.drag', {
                  defaultValue: 'Drag photo to reposition. Zoom or rotate to fit.',
                })}
              </p>
              <div className="flex items-center gap-4">
                <Label htmlFor="avatar-zoom" className="text-xs text-muted-foreground shrink-0">
                  {t('settings.avatar.upload.zoom', { defaultValue: 'Zoom' })}
                </Label>
                <input
                  id="avatar-zoom"
                  type="range"
                  min={1}
                  max={4}
                  step={0.05}
                  value={zoom}
                  disabled={busy}
                  onChange={(e) => {
                    setCropPixels(null);
                    setZoom(Number(e.target.value));
                  }}
                  className="w-full accent-foreground"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setCropPixels(null);
                    setCrop({ x: 0, y: 0 });
                    setRotation((value) => (value + 90) % 360);
                  }}
                >
                  <RotateCw size={16} className="mr-2" />
                  {t('settings.avatar.upload.rotate', { defaultValue: 'Rotate' })}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || (crop.x === 0 && crop.y === 0 && zoom === 1 && rotation === 0)}
                  onClick={resetCrop}
                >
                  {t('settings.avatar.upload.reset', { defaultValue: 'Reset' })}
                </Button>
                <label className="relative inline-flex items-center px-4 text-sm font-medium rounded-element border border-input cursor-pointer hover:bg-muted">
                  {t('settings.avatar.upload.change', { defaultValue: 'Change photo' })}
                  <input
                    type="file"
                    accept="image/*"
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    disabled={busy}
                    onChange={handleFileSelect}
                  />
                </label>
              </div>
              {explicitWarning && (
                <Alert role="alert">
                  <AlertDescription className="flex flex-col gap-4">
                    <span>
                      {t('settings.avatar.upload.explicitWarning', {
                        defaultValue:
                          'This photo looks explicit. Your profile picture is shown wherever you appear on Queer Guide. Use it anyway?',
                      })}
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void saveCrop(true)}
                      >
                        {t('settings.avatar.upload.explicitUseAnyway', {
                          defaultValue: 'Use it anyway',
                        })}
                      </Button>
                    </span>
                  </AlertDescription>
                </Alert>
              )}
              <div className="flex gap-2">
                <Button
                  onClick={() => void saveCrop()}
                  disabled={busy || !cropPixels}
                  className="flex-1"
                >
                  {busy && <TrackLoader size={16} className="mr-2" />}
                  {t('settings.avatar.upload.save', { defaultValue: 'Save photo' })}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setCropSrc(null);
                  }}
                >
                  {t('common.cancel', 'Cancel')}
                </Button>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ---------- Import ---------- */}
        <TabsContent value="import" className="mt-4 flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            {t('settings.avatar.import.privacy', {
              defaultValue:
                'We look this up through our own server via unavatar.io. What you type here is sent to unavatar.io from our infrastructure, never from your device, and the image is stored on our servers.',
            })}
          </p>
          <div className="grid grid-cols-[140px_1fr] gap-2">
            <Select
              value={source}
              onValueChange={(v) => {
                setSource(v);
                setEmailConfirmed(false);
                setImportPreview(null);
                setImportError(null);
              }}
            >
              <SelectTrigger
                aria-label={t('settings.avatar.import.source', { defaultValue: 'Import source' })}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {IMPORT_SOURCES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {sourceLabels[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                setImportPreview(null);
                setImportError(null);
              }}
              placeholder={
                needsEmailConfirm
                  ? t('settings.avatar.import.emailPlaceholder', { defaultValue: 'email address' })
                  : t('settings.avatar.import.handlePlaceholder', {
                      defaultValue: 'handle, e.g. mariposa',
                    })
              }
              autoComplete="off"
              spellCheck={false}
              aria-label={t('settings.avatar.import.identifier', {
                defaultValue: 'Handle or email to import from',
              })}
            />
          </div>
          {needsEmailConfirm && (
            <label
              htmlFor="gravatar-consent"
              className="flex items-start gap-2 text-xs text-muted-foreground"
            >
              <Checkbox
                id="gravatar-consent"
                checked={emailConfirmed}
                onCheckedChange={(c) => setEmailConfirmed(c === true)}
                className="mt-0.5"
              />
              <span>
                {t('settings.avatar.import.consent', {
                  defaultValue:
                    'I understand this email address will be sent to unavatar.io (via the queer.guide proxy) to look up a Gravatar image.',
                })}
              </span>
            </label>
          )}
          {importError && (
            <p className="text-xs text-destructive" role="alert">
              {importError}
            </p>
          )}
          {!importPreview ? (
            <Button
              onClick={resolveImport}
              disabled={busy || !identifier.trim() || (needsEmailConfirm && !emailConfirmed)}
            >
              {busy && <TrackLoader size={16} className="mr-2" />}
              {t('settings.avatar.import.lookUp', { defaultValue: 'Look up' })}
            </Button>
          ) : (
            <div className="flex items-center gap-4">
              <img
                src={importPreview}
                alt={t('settings.avatar.import.previewAlt', {
                  defaultValue: 'Imported avatar preview',
                })}
                className="w-16 h-16 rounded-full object-cover"
              />
              <div className="flex gap-2">
                <Button onClick={confirmImport} disabled={busy}>
                  {t('settings.avatar.import.use', { defaultValue: 'Use this' })}
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => setImportPreview(null)}>
                  {t('settings.avatar.import.tryAnother', { defaultValue: 'Try another' })}
                </Button>
              </div>
            </div>
          )}
        </TabsContent>

        {/* ---------- Create ---------- */}
        <TabsContent value="create" className="mt-4 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium" id="avatar-style-label">
              {t('settings.avatar.create.style', { defaultValue: 'Style' })}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setStyleIdx(Math.floor(Math.random() * STYLE_PRESETS.length));
                setSkin(SKIN_TONES[Math.floor(Math.random() * SKIN_TONES.length)]);
                setHairColor(HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)]);
              }}
            >
              <RefreshCw className="h-4 w-4" />
              {t('settings.avatar.create.reroll', { defaultValue: 'Reroll' })}
            </Button>
          </div>
          <div
            className="grid grid-cols-3 gap-2 @[24rem]:grid-cols-6"
            role="group"
            aria-labelledby="avatar-style-label"
          >
            {STYLE_PRESETS.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setStyleIdx(i)}
                aria-pressed={styleIdx === i}
                aria-label={t('settings.avatar.create.styleN', {
                  defaultValue: 'Style {{n}}',
                  n: i + 1,
                })}
                className={cn(
                  // min-w-0 / min-h-0: aria-labelled buttons get a global 44px
                  // minimum, which with aspect-square overflowed narrow grids.
                  'aspect-square min-h-0 min-w-0 rounded-element flex items-center justify-center transition-colors',
                  styleIdx === i
                    ? 'bg-surface-container ring-2 ring-foreground'
                    : 'bg-surface-container hover:bg-surface-container-high',
                )}
              >
                <div className="h-full w-full p-1">
                  <BigHead {...buildConfig(i, skin, hairColor, accessory)} />
                </div>
              </button>
            ))}
          </div>

          {/* Narrow: label left, picker right, one row each. Wide: three columns. */}
          <div className="grid gap-2 @[24rem]:grid-cols-3">
            <div className="flex items-center justify-between gap-2 @[24rem]:flex-col @[24rem]:items-stretch @[24rem]:gap-1">
              <Label htmlFor="avatar-skin" className="text-xs text-muted-foreground">
                {t('settings.avatar.create.skin', { defaultValue: 'Skin tone' })}
              </Label>
              <Select value={skin} onValueChange={(v) => setSkin(v as AvatarConfig['skinTone'])}>
                <SelectTrigger
                  id="avatar-skin"
                  className="h-9 w-36 px-2.5 capitalize @[24rem]:w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SKIN_TONES.map((s) => (
                    <SelectItem key={s} value={s} className="capitalize">
                      {skinLabels[s] ?? s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between gap-2 @[24rem]:flex-col @[24rem]:items-stretch @[24rem]:gap-1">
              <Label htmlFor="avatar-hair" className="text-xs text-muted-foreground">
                {t('settings.avatar.create.hair', { defaultValue: 'Hair color' })}
              </Label>
              <Select
                value={hairColor}
                onValueChange={(v) => setHairColor(v as AvatarConfig['hairColor'])}
              >
                <SelectTrigger
                  id="avatar-hair"
                  className="h-9 w-36 px-2.5 capitalize @[24rem]:w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {HAIR_COLORS.map((h) => (
                    <SelectItem key={h} value={h} className="capitalize">
                      {hairLabels[h] ?? h}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between gap-2 @[24rem]:flex-col @[24rem]:items-stretch @[24rem]:gap-1">
              <Label htmlFor="avatar-accessory" className="text-xs text-muted-foreground">
                {t('settings.avatar.create.accessory', { defaultValue: 'Accessory' })}
              </Label>
              <Select
                value={accessory}
                onValueChange={(v) => setAccessory(v as AvatarConfig['accessory'])}
              >
                <SelectTrigger
                  id="avatar-accessory"
                  className="h-9 w-36 px-2.5 capitalize @[24rem]:w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACCESSORIES.map((a) => (
                    <SelectItem key={a} value={a}>
                      {accessoryLabels[a] ?? a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button onClick={saveBuilder} disabled={busy}>
            {busy && <TrackLoader size={16} className="mr-2" />}
            {t('settings.avatar.create.use', { defaultValue: 'Use this avatar' })}
          </Button>
        </TabsContent>
      </Tabs>
    </div>
  );
}
