/**
 * EventSeriesFields — recurrence + festival grouping for event submissions.
 *
 * Recurrence: lets a contributor express "every 1st Saturday", weekly-on-days, etc.,
 * captured as a canonical recurrence_rule (the shape expand_event_recurrence expands).
 * Festival: link the event to an existing festival/series or propose a new one.
 *
 * Writes into the generic submission form state via setFields (keys pass through the
 * passthrough() Zod schema into community_submissions.data).
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Repeat, CalendarRange, X } from '@/components/icons';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useFestivalSearch, type FestivalHit } from '@/hooks/submission/useFestivalSearch';
import { ordinalKey, recurrenceText, weekdayName } from '@/lib/recurrenceText';
import {
  describeRecurrence,
  WEEKDAY_CODES,
  ORDINAL_OPTIONS,
  type CanonicalRecurrence,
} from '@/lib/recurrence';

type Mode = 'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly_date' | 'monthly_weekday';

interface EventSeriesFieldsProps {
  data: Record<string, unknown>;
  setFields: (fields: Record<string, unknown>) => void;
}

function ruleToMode(rule: CanonicalRecurrence | null): Mode {
  if (!rule) return 'none';
  if (rule.freq === 'DAILY') return 'daily';
  if (rule.freq === 'WEEKLY') return rule.interval === 2 ? 'biweekly' : 'weekly';
  return rule.bySetPos ? 'monthly_weekday' : 'monthly_date';
}

export function EventSeriesFields({ data, setFields }: EventSeriesFieldsProps) {
  const { t, i18n } = useTranslation();
  const rule = (data.recurrence_rule as CanonicalRecurrence | null | undefined) ?? null;
  const mode = ruleToMode(rule);

  const applyRule = (next: CanonicalRecurrence | null) => {
    setFields({
      recurrence_rule: next,
      is_recurring: !!next,
      // Stored text stays English; the page shows recurrenceText().
      recurrence_pattern: describeRecurrence(next) ?? null,
    });
  };

  const onModeChange = (m: Mode) => {
    switch (m) {
      case 'none':
        return applyRule(null);
      case 'daily':
        return applyRule({ freq: 'DAILY', interval: 1, until: rule?.until });
      case 'weekly':
        return applyRule({
          freq: 'WEEKLY',
          interval: 1,
          byDay: rule?.byDay ?? [],
          until: rule?.until,
        });
      case 'biweekly':
        return applyRule({
          freq: 'WEEKLY',
          interval: 2,
          byDay: rule?.byDay ?? [],
          until: rule?.until,
        });
      case 'monthly_date':
        return applyRule({ freq: 'MONTHLY', interval: 1, until: rule?.until });
      case 'monthly_weekday':
        return applyRule({
          freq: 'MONTHLY',
          interval: 1,
          byDay: rule?.byDay?.length ? [rule.byDay[0]] : ['SA'],
          bySetPos: rule?.bySetPos ?? 1,
          until: rule?.until,
        });
    }
  };

  const toggleDay = (code: string) => {
    if (!rule) return;
    const current = rule.byDay ?? [];
    const next = current.includes(code) ? current.filter((d) => d !== code) : [...current, code];
    applyRule({ ...rule, byDay: WEEKDAY_CODES.filter((c) => next.includes(c)) });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* ── Recurrence ─────────────────────────────────────────── */}
      <div className="flex flex-col gap-2">
        <Label className="flex items-center gap-1.5 text-sm font-semibold">
          <Repeat size={16} /> {t('submission.recurrence.label')}
        </Label>
        <Select value={mode} onValueChange={(v) => onModeChange(v as Mode)}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">{t('submission.recurrence.none')}</SelectItem>
            <SelectItem value="daily">{t('submission.recurrence.daily')}</SelectItem>
            <SelectItem value="weekly">{t('submission.recurrence.weeklyOption')}</SelectItem>
            <SelectItem value="biweekly">{t('submission.recurrence.biweeklyOption')}</SelectItem>
            <SelectItem value="monthly_weekday">
              {t('submission.recurrence.monthlyWeekdayOption')}
            </SelectItem>
            <SelectItem value="monthly_date">
              {t('submission.recurrence.monthlyDateOption')}
            </SelectItem>
          </SelectContent>
        </Select>

        {/* Weekly / biweekly day picker */}
        {rule?.freq === 'WEEKLY' && (
          <div className="flex flex-wrap gap-2 mt-2">
            {WEEKDAY_CODES.map((code) => {
              const selected = rule.byDay?.includes(code);
              return (
                <Button
                  key={code}
                  type="button"
                  variant={selected ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => toggleDay(code)}
                >
                  {weekdayName(code, i18n.language, 'short')}
                </Button>
              );
            })}
          </div>
        )}

        {/* Monthly-on-Nth-weekday picker */}
        {mode === 'monthly_weekday' && rule && (
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            <span className="text-sm text-muted-foreground">
              {t('submission.recurrence.onThe')}
            </span>
            <Select
              value={String(rule.bySetPos ?? 1)}
              onValueChange={(v) => applyRule({ ...rule, bySetPos: Number(v) })}
            >
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ORDINAL_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={String(o.value)}>
                    {t(ordinalKey(o.value))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={rule.byDay?.[0] ?? 'SA'}
              onValueChange={(v) => applyRule({ ...rule, byDay: [v] })}
            >
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WEEKDAY_CODES.map((code) => (
                  <SelectItem key={code} value={code}>
                    {weekdayName(code, i18n.language, 'long')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* End date */}
        {rule && (
          <div className="flex flex-col gap-1 mt-2">
            <Label className="text-xs">{t('submission.recurrence.endsOn')}</Label>
            <Input
              type="date"
              value={rule.until?.slice(0, 10) ?? ''}
              onChange={(e) =>
                applyRule({
                  ...rule,
                  until: e.target.value ? new Date(e.target.value).toISOString() : undefined,
                })
              }
              className="max-w-48"
            />
          </div>
        )}

        {rule && (
          <p className="text-xs text-muted-foreground mt-1">
            {recurrenceText(rule, t, i18n.language)}
          </p>
        )}
      </div>

      {/* ── Festival / series grouping ─────────────────────────── */}
      <FestivalPicker data={data} setFields={setFields} />
    </div>
  );
}

// ── Festival picker ──────────────────────────────────────────────

const FESTIVAL_TYPES = [
  'festival',
  'pride',
  'fetish',
  'bear',
  'circuit',
  'film',
  'sports',
  'conference',
  'series',
  'other',
];

function FestivalPicker({ data, setFields }: EventSeriesFieldsProps) {
  const { t } = useTranslation();
  const festivalId = (data.festival_id as string | null) ?? null;
  const festivalName = (data.festival_name as string | undefined) ?? '';
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const linked = useMemo(() => !!(festivalId && festivalName), [festivalId, festivalName]);

  const hits = useFestivalSearch(query, !linked && !creating);

  const selectExisting = (f: FestivalHit) => {
    setFields({ festival_id: f.id, festival_name: f.name, festival_type: f.festival_type ?? null });
    setQuery('');
  };

  const clearFestival = () => {
    setFields({ festival_id: null, festival_name: null, festival_type: null });
    setCreating(false);
    setQuery('');
  };

  return (
    <div className="flex flex-col gap-2">
      <Label className="flex items-center gap-1.5 text-sm font-semibold">
        <CalendarRange size={16} /> {t('submission.festival.label')}
      </Label>
      <p className="text-xs text-muted-foreground">{t('submission.festival.hint')}</p>

      {/* Linked state */}
      {linked && (
        <div className="flex items-center justify-between gap-2 rounded-element p-2 bg-surface-container">
          <span className="text-sm font-medium">{festivalName}</span>
          <Button type="button" variant="ghost" size="sm" onClick={clearFestival} className="gap-1">
            <X size={14} /> {t('submission.festival.remove')}
          </Button>
        </div>
      )}

      {/* Create-new state */}
      {!linked && creating && (
        <div className="flex flex-col gap-2">
          <Input
            placeholder={t('submission.festival.namePlaceholder')}
            value={festivalName}
            onChange={(e) => setFields({ festival_id: null, festival_name: e.target.value })}
          />
          <Select
            value={(data.festival_type as string) ?? 'series'}
            onValueChange={(v) => setFields({ festival_type: v })}
          >
            <SelectTrigger className="max-w-48">
              <SelectValue placeholder={t('submission.festival.type')} />
            </SelectTrigger>
            <SelectContent>
              {FESTIVAL_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {t(`submission.festival.types.${type}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button
            type="button"
            onClick={clearFestival}
            className="text-xs text-muted-foreground underline self-start"
          >
            {t('submission.festival.cancel')}
          </button>
        </div>
      )}

      {/* Search state */}
      {!linked && !creating && (
        <div className="flex flex-col gap-2">
          <Input
            placeholder={t('submission.festival.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {hits.length > 0 && (
            <ul className="m-0 p-0 list-none flex flex-col gap-1 rounded-element bg-surface-container">
              {hits.map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => selectExisting(f)}
                    className="w-full text-left px-2 py-2 text-sm hover:bg-muted"
                  >
                    {f.name}
                    {f.festival_type ? (
                      <span className="text-xs text-muted-foreground">
                        {' '}
                        ·{' '}
                        {t(`submission.festival.types.${f.festival_type}`, {
                          defaultValue: f.festival_type,
                        })}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => {
              setCreating(true);
              setFields({ festival_id: null, festival_type: 'series' });
            }}
            className="text-xs text-foreground underline self-start"
          >
            + {t('submission.festival.create')}
          </button>
        </div>
      )}
    </div>
  );
}
