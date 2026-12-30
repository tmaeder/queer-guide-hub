import {
  mediaKey,
  mediaMetadataPattern,
  mediaKindKey,
  mediaTitleKey,
  personalityMedia,
  mediaIdentity,
  hasMediaIdentity,
  appendMediaUrl,
  replaceMediaUrl,
  pruneOrphanMediaMetadata,
} from '@/lib/personalityMedia';
import { useMemo, useState } from 'react';
import { Globe, Music, Plus, ShoppingBag, X } from '@/components/icons';
import { Twitter, Instagram, Linkedin, Github, Facebook, Youtube } from '@/components/icons/brand';
import { PLATFORMS as socialPlatforms } from '@/lib/social/registry';
import { FieldWrapper } from './FieldWrapper';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { FieldProps } from './FieldRenderer';

interface PlatformDef {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  detect?: RegExp;
  placeholder: string;
}

const PLATFORMS: PlatformDef[] = [
  {
    key: 'instagram',
    label: 'Instagram',
    icon: Instagram,
    detect: /instagram\.com\//i,
    placeholder: 'https://instagram.com/username',
  },
  {
    key: 'facebook',
    label: 'Facebook',
    icon: Facebook,
    detect: /facebook\.com\//i,
    placeholder: 'https://facebook.com/username',
  },
  {
    key: 'twitter',
    label: 'X (Twitter)',
    icon: Twitter,
    detect: /(?:twitter|x)\.com\//i,
    placeholder: 'https://x.com/username',
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    icon: Music,
    detect: /tiktok\.com\//i,
    placeholder: 'https://tiktok.com/@username',
  },
  {
    key: 'youtube',
    label: 'YouTube',
    icon: Youtube,
    detect: /youtube\.com\//i,
    placeholder: 'https://youtube.com/@username',
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    icon: Linkedin,
    detect: /linkedin\.com\//i,
    placeholder: 'https://linkedin.com/in/username',
  },
  {
    key: 'github',
    label: 'GitHub',
    icon: Github,
    detect: /github\.com\//i,
    placeholder: 'https://github.com/username',
  },
  {
    key: 'threads',
    label: 'Threads',
    icon: Globe,
    detect: /threads\.net\//i,
    placeholder: 'https://threads.net/@username',
  },
  {
    key: 'bluesky',
    label: 'Bluesky',
    icon: Globe,
    detect: /bsky\.app\//i,
    placeholder: 'https://bsky.app/profile/handle',
  },
  {
    key: 'mastodon',
    label: 'Mastodon',
    icon: Globe,
    detect: /mastodon|@.+@/i,
    placeholder: 'https://mastodon.social/@username',
  },
  {
    key: 'spotify',
    label: 'Spotify',
    icon: Music,
    detect: /spotify\.com\//i,
    placeholder: 'https://open.spotify.com/artist/...',
  },
  {
    key: 'apple_music',
    label: 'Apple Music',
    icon: Music,
    detect: socialPlatforms.find((p) => p.key === 'apple_music')?.detect,
    placeholder: 'https://music.apple.com/de/artist/...',
  },
  {
    key: 'soundcloud',
    label: 'SoundCloud',
    icon: Music,
    detect: /soundcloud\.com\//i,
    placeholder: 'https://soundcloud.com/username',
  },
  {
    key: 'patreon',
    label: 'Patreon',
    icon: Globe,
    detect: /patreon\.com\//i,
    placeholder: 'https://patreon.com/username',
  },
  {
    key: 'shop',
    label: 'Shop / Merch',
    icon: ShoppingBag,
    placeholder: 'https://shop.example.com',
  },
  { key: 'website', label: 'Website', icon: Globe, placeholder: 'https://example.com' },
];

const PLATFORM_MAP = new Map(PLATFORMS.map((p) => [p.key, p]));

function detectPlatformKey(url: string): string {
  for (const p of PLATFORMS) {
    if (p.detect?.test(url)) return p.key;
  }
  return 'website';
}

function toRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string') out[k.toLowerCase()] = v;
  }
  return out;
}

export function SocialLinksField({ field, value, onChange, error, disabled }: FieldProps) {
  const links = useMemo(() => toRecord(value), [value]);
  const [quickAdd, setQuickAdd] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [duplicateMediaKey, setDuplicateMediaKey] = useState<string>();
  const media = personalityMedia(mediaUrl.trim());
  const candidateIdentity = mediaIdentity(mediaUrl.trim());
  const alreadyAdded = candidateIdentity !== null && hasMediaIdentity(links, candidateIdentity);
  const addMedia = () => {
    if (!media || alreadyAdded) return;
    const next = appendMediaUrl(links, mediaUrl);
    if (!next) return;
    update(next);
    setMediaUrl('');
  };
  const [pickerOpen, setPickerOpen] = useState(false);

  const update = (next: Record<string, string>) => {
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(next)) {
      if (v.trim() !== '') cleaned[k] = v.trim();
    }
    onChange(field.personalityMedia ? pruneOrphanMediaMetadata(cleaned) : cleaned);
  };

  const setUrl = (key: string, url: string) => {
    if (field.personalityMedia && mediaKey.test(key)) {
      const next = replaceMediaUrl(links, key, url);
      if (!next) {
        setDuplicateMediaKey(key);
        return;
      }
      setDuplicateMediaKey(undefined);
      update(next);
      return;
    }
    update({ ...links, [key]: url });
  };
  const remove = (key: string) => {
    const next = { ...links };
    delete next[key];
    if (field.personalityMedia && mediaKey.test(key)) {
      delete next[mediaTitleKey(key)];
      delete next[mediaKindKey(key)];
      setDuplicateMediaKey(undefined);
    }
    update(next);
  };

  const addPlatform = (key: string) => {
    if (links[key] !== undefined) return;
    update({ ...links, [key]: '' });
    setPickerOpen(false);
  };

  const handleQuickAdd = () => {
    const url = quickAdd.trim();
    if (!url) return;
    const normalized = url.startsWith('http') ? url : `https://${url}`;
    const key = detectPlatformKey(normalized);
    update({ ...links, [key]: normalized });
    setQuickAdd('');
  };

  const entries = Object.entries(links).filter(
    ([key]) => !field.personalityMedia || !mediaMetadataPattern.test(key),
  );
  const availablePlatforms = PLATFORMS.filter((p) => links[p.key] === undefined);

  return (
    <FieldWrapper field={field} error={error}>
      <div className="flex flex-col gap-2">
        {entries.map(([key, url]) => {
          const def =
            field.personalityMedia && mediaKey.test(key)
              ? {
                  label: personalityMedia(url)?.provider ?? 'Invalid media',
                  icon: Music,
                  placeholder: 'https://...',
                }
              : PLATFORM_MAP.get(key);
          const Icon = def?.icon ?? Globe;
          return (
            <div key={key} className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 w-32 shrink-0 text-sm">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{def?.label ?? key}</span>
              </div>
              <Input
                value={url}
                onChange={(e) => setUrl(key, e.target.value)}
                placeholder={def?.placeholder ?? 'https://...'}
                disabled={disabled}
                className="flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => remove(key)}
                disabled={disabled}
                aria-label={`Remove ${def?.label ?? key}`}
              >
                <X className="h-4 w-4" />
              </Button>
              {duplicateMediaKey === key && (
                <p role="alert" className="w-full text-sm">
                  This media is already listed.
                </p>
              )}
              {field.personalityMedia && mediaKey.test(key) && personalityMedia(url)?.video && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={links[mediaKindKey(key)] === 'trailer'}
                    onChange={(event) =>
                      update({
                        ...links,
                        [mediaKindKey(key)]: event.target.checked ? 'trailer' : '',
                      })
                    }
                  />
                  Movie trailer
                </label>
              )}
              {field.personalityMedia && mediaKey.test(key) && (
                <Input
                  value={links[mediaTitleKey(key)] ?? ''}
                  onChange={(event) =>
                    onChange(
                      pruneOrphanMediaMetadata({
                        ...links,
                        [mediaTitleKey(key)]: event.target.value,
                      }),
                    )
                  }
                  aria-label={`${def?.label} playlist or video title`}
                  placeholder="Playlist or video title"
                  disabled={disabled}
                  maxLength={120}
                />
              )}
            </div>
          );
        })}

        {!disabled && (
          <div className="flex flex-col gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Input
                value={quickAdd}
                onChange={(e) => setQuickAdd(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleQuickAdd();
                  }
                }}
                placeholder="Paste any social URL — platform auto-detected"
                className="flex-1"
              />
              <Button type="button" onClick={handleQuickAdd} disabled={!quickAdd.trim()}>
                <Plus className="h-4 w-4 mr-1" /> Add
              </Button>
            </div>

            {field.personalityMedia && (
              <div className="space-y-2">
                <p className="text-sm">
                  Add public playlists from YouTube, Apple Music, SoundCloud or Spotify, or
                  individual YouTube videos. Mark movie trailers after adding them.
                </p>
                <div className="flex gap-2">
                  <Input
                    aria-label="Playlist or video URL"
                    placeholder="Playlist or video URL"
                    value={mediaUrl}
                    onChange={(event) => setMediaUrl(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        addMedia();
                      }
                    }}
                  />
                  <Button type="button" disabled={!media || alreadyAdded} onClick={addMedia}>
                    {media?.video ? 'Add video' : 'Add playlist'}
                  </Button>
                </div>
                {alreadyAdded && <p role="alert">This media is already listed.</p>}
                {mediaUrl && !media && (
                  <p role="alert">Use full HTTPS playlist or YouTube video URL.</p>
                )}
              </div>
            )}
            {availablePlatforms.length > 0 && (
              <Select
                open={pickerOpen}
                onOpenChange={setPickerOpen}
                value=""
                onValueChange={addPlatform}
              >
                <SelectTrigger className="w-fit">
                  <SelectValue placeholder="+ Add platform" />
                </SelectTrigger>
                <SelectContent>
                  {availablePlatforms.map((p) => {
                    const Icon = p.icon;
                    return (
                      <SelectItem key={p.key} value={p.key}>
                        <span className="flex items-center gap-2">
                          <Icon className="h-4 w-4" />
                          {p.label}
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            )}
          </div>
        )}
      </div>
    </FieldWrapper>
  );
}
