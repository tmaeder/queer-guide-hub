/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import de from '@/i18n/locales/de.json';

const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));

vi.mock('@/hooks/useVenueCheckins', () => ({
  useVenueCheckins: () => ({ checkInAtVenue: vi.fn(), loading: false }),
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
  });

  it('renders nothing for a signed-out visitor', () => {
    expect(renderButton().container).toBeEmptyDOMElement();
  });

  it('shows the whole dialog in German', () => {
    auth.user = { id: 'u1' };
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Einchecken' }));

    const dialog = screen.getByRole('dialog', { name: 'Privat einchecken' });
    expect(dialog).toHaveTextContent('nach 30 Tagen gelöscht');
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Check-in für andere sichtbar machen' }));
    expect(dialog).toHaveTextContent('Nur du siehst deinen genauen Standort.');
    expect(dialog).not.toHaveTextContent(/venues\.|common\.|location|check-in visible/i);
  });
});
