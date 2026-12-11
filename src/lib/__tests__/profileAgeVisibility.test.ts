import { describe, expect, it, vi, afterEach } from 'vitest';
import { previewFilterProfile } from '@/lib/profileLens';

afterEach(() => vi.useRealTimers());

const own = (age_visibility?: string) => ({
  id: 'p1',
  user_id: 'u1',
  display_name: 'Sam',
  date_of_birth: '1990-06-15',
  privacy_settings: { profile_visibility: 'public', ...(age_visibility ? { age_visibility } : {}) },
});

describe('previewFilterProfile: age', () => {
  it('never passes the date of birth to a preview lens', () => {
    for (const lens of ['public', 'community'] as const) {
      expect(previewFilterProfile(own('public'), lens)).not.toHaveProperty('date_of_birth');
    }
  });

  it('hides the age unless the member opted in', () => {
    expect(previewFilterProfile(own(), 'public')).not.toHaveProperty('age');
    expect(previewFilterProfile(own('private'), 'community')).not.toHaveProperty('age');
  });

  it('shows whole years when opted in', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 14)); // day before the birthday
    expect(previewFilterProfile(own('public'), 'public').age).toBe(35);
    vi.setSystemTime(new Date(2026, 5, 15));
    expect(previewFilterProfile(own('public'), 'community').age).toBe(36);
  });
});
