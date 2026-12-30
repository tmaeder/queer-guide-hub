/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import de from '@/i18n/locales/de.json';

const { auth, checkInAtVenue } = vi.hoisted(() => ({
  auth: { user: null as { id: string } | null },
  checkInAtVenue: vi.fn(),
}));

vi.mock('@/hooks/useVenueCheckins', () => ({
  useVenueCheckins: () => ({ checkInAtVenue, loading: false }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));

import { VenueCheckInButton } from '../VenueCheckInButton';

const i18n = createInstance();
void i18n.use(initReactI18next).init({
  lng: 'de',
  resources: { de: { translation: de } },
  interpolation: { escapeValue: false },
});

const renderButton = () =>
  render(
    <I18nextProvider i18n={i18n}>
      <VenueCheckInButton venueId="v1" venueName="Bar" venueLatitude={47.3} venueLongitude={8.5} />
    </I18nextProvider>,
  );

describe('VenueCheckInButton', () => {
  beforeEach(() => {
    auth.user = null;
    checkInAtVenue.mockReset();
    checkInAtVenue.mockResolvedValue({ success: false });
  });

  it('renders nothing for a signed-out visitor', () => {
    expect(renderButton().container).toBeEmptyDOMElement();
  });

  it('shows the whole dialog in German', () => {
    auth.user = { id: 'u1' };
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Einchecken' }));

    const dialog = screen.getByRole('dialog', { name: 'Am Ort einchecken' });
    expect(dialog).toHaveTextContent('älter als 30 Tage');
    expect(dialog).toHaveTextContent('Berechtigte Administrator*innen');
    expect(dialog).toHaveTextContent('ohne die genauen Koordinaten deines Geräts');
    expect(dialog).toHaveTextContent('Bluesky');
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeInTheDocument();
    const share = screen.getByRole('switch', {
      name: 'Diesen Check-in mit anderen Mitgliedern teilen',
    });
    expect(share).not.toBeChecked();
    expect(dialog).not.toHaveTextContent(
      /100 m genau|1 km genau|Nur du siehst deinen genauen Standort/,
    );
    expect(screen.queryByRole('combobox')).toBeNull();
    fireEvent.click(share);
    expect(share).toBeChecked();
    expect(dialog).not.toHaveTextContent(/venues\.|common\.|location|check-in visible/i);
  });

  it('keeps location visibility private and preserves the explicit check-in sharing choice', () => {
    auth.user = { id: 'u1' };
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Einchecken' }));
    const dialog = screen.getByRole('dialog', { name: 'Am Ort einchecken' });
    const submit = () =>
      fireEvent.click(within(dialog).getByRole('button', { name: 'Einchecken' }));
    submit();
    expect(checkInAtVenue).toHaveBeenCalledWith('v1', 47.3, 8.5, {
      isPublic: false,
      locationVisibility: 'private',
    });
    fireEvent.click(
      screen.getByRole('switch', { name: 'Diesen Check-in mit anderen Mitgliedern teilen' }),
    );
    submit();
    expect(checkInAtVenue).toHaveBeenLastCalledWith('v1', 47.3, 8.5, {
      isPublic: true,
      locationVisibility: 'private',
    });
  });
});
