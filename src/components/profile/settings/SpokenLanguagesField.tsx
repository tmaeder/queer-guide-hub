import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronsUpDown, X } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  COMMON_LANGUAGE_CODES,
  MAX_SPOKEN_LANGUAGES,
  languageName,
  languageOptions,
} from '@/lib/spokenLanguages';

interface SpokenLanguagesFieldProps {
  value: string[];
  onValueChange: (codes: string[]) => void;
  id?: string;
  disabled?: boolean;
}

/**
 * Searchable multi-select for `profiles.languages`. Stores ISO codes; names
 * render in the reader's UI language. Common languages are listed first.
 */
export function SpokenLanguagesField({
  value,
  onValueChange,
  id,
  disabled,
}: SpokenLanguagesFieldProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en';
  const [open, setOpen] = useState(false);

  const options = useMemo(() => languageOptions(locale), [locale]);
  const common = useMemo(
    () => options.filter((o) => COMMON_LANGUAGE_CODES.includes(o.code)),
    [options],
  );
  const rest = useMemo(
    () => options.filter((o) => !COMMON_LANGUAGE_CODES.includes(o.code)),
    [options],
  );
  const atLimit = value.length >= MAX_SPOKEN_LANGUAGES;

  const toggle = (code: string) => {
    if (value.includes(code)) onValueChange(value.filter((c) => c !== code));
    else if (!atLimit) onValueChange([...value, code]);
  };

  const renderItem = (o: (typeof options)[number]) => {
    const selected = value.includes(o.code);
    return (
      <CommandItem
        key={o.code}
        // cmdk filters on `value`; include both names so "Deutsch" and "German" match.
        value={`${o.label} ${o.endonym ?? ''} ${o.code}`}
        disabled={!selected && atLimit}
        onSelect={() => toggle(o.code)}
      >
        <Check className={cn('mr-2 h-4 w-4', selected ? 'opacity-100' : 'opacity-0')} />
        <span>{o.label}</span>
        {o.endonym && (
          <span lang={o.code} className="ml-2 text-muted-foreground">
            {o.endonym}
          </span>
        )}
      </CommandItem>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className={cn(
              'h-10 w-full justify-between rounded-element px-4 py-2 font-normal',
              value.length === 0 && 'text-muted-foreground',
            )}
          >
            <span className="truncate">
              {value.length > 0
                ? value.map((c) => languageName(c, locale)).join(', ')
                : t('settings.basicInfo.languagesPlaceholder', {
                    defaultValue: 'Add languages',
                  })}
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          <Command>
            <CommandInput
              placeholder={t('settings.basicInfo.languagesSearch', {
                defaultValue: 'Search languages…',
              })}
            />
            <CommandList>
              <CommandEmpty>
                {t('settings.basicInfo.languagesNoMatch', { defaultValue: 'No match.' })}
              </CommandEmpty>
              <CommandGroup
                heading={t('settings.basicInfo.languagesCommon', { defaultValue: 'Common' })}
              >
                {common.map(renderItem)}
              </CommandGroup>
              <CommandGroup
                heading={t('settings.basicInfo.languagesAll', { defaultValue: 'All languages' })}
              >
                {rest.map(renderItem)}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {value.length > 0 && (
        <ul
          className="flex flex-wrap gap-2"
          aria-label={t('settings.basicInfo.languagesSelected', {
            defaultValue: 'Selected languages',
          })}
        >
          {value.map((code) => {
            const name = languageName(code, locale);
            return (
              <li key={code}>
                <Badge variant="secondary" className="rounded-badge gap-1 pr-1">
                  {name}
                  <button
                    type="button"
                    aria-label={t('settings.basicInfo.languagesRemove', {
                      defaultValue: 'Remove {{name}}',
                      name,
                    })}
                    className="rounded-badge p-0.5 hover:bg-accent"
                    onClick={() => onValueChange(value.filter((c) => c !== code))}
                    disabled={disabled}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
      {atLimit && (
        <p className="text-xs text-muted-foreground">
          {t('settings.basicInfo.languagesLimit', {
            defaultValue: 'Up to {{count}} languages.',
            count: MAX_SPOKEN_LANGUAGES,
          })}
        </p>
      )}
    </div>
  );
}
