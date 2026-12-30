import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { endOfMonth, endOfWeek, startOfMonth, startOfWeek } from 'date-fns';
import { CalendarToolbar } from '@/components/hub/calendar/CalendarToolbar';
import { DayView } from '@/components/hub/calendar/DayView';
import { MonthGrid } from '@/components/hub/calendar/MonthGrid';
import { useCalendarItems } from '@/components/hub/calendar/useCalendarItems';
import { useCalendarLayers } from '@/components/hub/calendar/useCalendarLayers';
import { useCalendarState } from '@/components/hub/calendar/useCalendarState';
import { WeekView } from '@/components/hub/calendar/WeekView';
import { HubModuleHeader } from '@/components/hub/HubModuleHeader';
import { TripsStrip } from '@/components/hub/TripsStrip';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useIsMobile } from '@/hooks/use-mobile';

type PlansSection = 'calendar' | 'trips';

export function PlansWorkspace() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSection = searchParams.get('section');
  const hasTripSeed = Boolean(searchParams.get('cityId'));
  const section: PlansSection =
    requestedSection === 'trips' || (requestedSection !== 'calendar' && hasTripSeed)
      ? 'trips'
      : 'calendar';
  const { view, date, setView, goToday, goPrev, goNext, goDay } = useCalendarState(
    isMobile ? 'day' : 'month',
  );
  const { enabled, toggle } = useCalendarLayers();

  const setSection = (nextSection: PlansSection) => {
    setSearchParams((previous) => {
      if (nextSection === 'calendar') previous.delete('section');
      else previous.set('section', nextSection);
      return previous;
    });
  };

  const { from, to } = useMemo(() => {
    if (view === 'month') {
      return {
        from: startOfWeek(startOfMonth(date), { weekStartsOn: 1 }),
        to: endOfWeek(endOfMonth(date), { weekStartsOn: 1 }),
      };
    }
    if (view === 'week') {
      return {
        from: startOfWeek(date, { weekStartsOn: 1 }),
        to: endOfWeek(date, { weekStartsOn: 1 }),
      };
    }
    const from = new Date(date);
    from.setHours(0, 0, 0, 0);
    const to = new Date(date);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }, [view, date]);

  const { byDay, loading } = useCalendarItems(from, to, enabled);

  return (
    <div className="flex flex-col gap-6">
      <HubModuleHeader
        title={t('hub.modules.plans', { defaultValue: 'Plans' })}
        description={t('hub.plans.description', {
          defaultValue: 'Your commitments, queer calendar and trips.',
        })}
      />

      <Tabs value={section} activationMode="manual">
        <TabsList aria-label={t('hub.plans.sectionLabel', { defaultValue: 'Plans view' })}>
          <TabsTrigger value="calendar" onClick={() => setSection('calendar')}>
            {t('hub.plans.sections.calendar', { defaultValue: 'Calendar' })}
          </TabsTrigger>
          <TabsTrigger value="trips" onClick={() => setSection('trips')}>
            {t('hub.plans.sections.trips', { defaultValue: 'Trips' })}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {section === 'trips' ? (
        <section aria-label={t('hub.plans.trips', { defaultValue: 'Your trips' })}>
          <TripsStrip hideTitle />
        </section>
      ) : (
        <section
          className="flex flex-col gap-4"
          aria-label={t('hub.plans.sections.calendar', { defaultValue: 'Calendar' })}
        >
          <CalendarToolbar
            view={view}
            date={date}
            onView={setView}
            onPrev={goPrev}
            onNext={goNext}
            onToday={goToday}
            enabledLayers={enabled}
            onToggleLayer={toggle}
            onOpenTrips={() => setSection('trips')}
          />

          {loading ? (
            <div className="flex items-center justify-center py-16">
              <TrackLoader size={20} />
            </div>
          ) : view === 'month' ? (
            <MonthGrid date={date} byDay={byDay} onSelectDay={goDay} />
          ) : view === 'week' ? (
            <WeekView date={date} byDay={byDay} onSelectDay={goDay} />
          ) : (
            <DayView date={date} byDay={byDay} />
          )}
        </section>
      )}
    </div>
  );
}
