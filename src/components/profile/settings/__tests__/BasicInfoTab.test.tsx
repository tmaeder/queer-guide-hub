/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/usePageFetchers', () => ({ updateRowsBy: vi.fn() }));
vi.mock('@/hooks/useProfessions', () => ({
  useProfessions: () => ({ professions: ['Activist'], loading: false }),
}));

import { BasicInfoTab } from '../BasicInfoTab';

describe('BasicInfoTab', () => {
  it('renders', () => {
    const { container } = render(
      <BasicInfoTab
        formData={
          {
            first_name: '',
            last_name: '',
            chosen_name: '',
            display_name: '',
            pronouns: '',
            pronoun_tags: [],
            name_pronunciation: '',
            bio: '',
            location: '',
            date_of_birth: '',
            occupation: '',
            education: '',
            privacy_settings: {
              profile_visibility: 'public',
              email_visible: false,
              phone_visible: false,
            },
            social_links: {},
          } as never
        }
        profile={{} as never}
        user={{ id: 'u1', email: 'x@y.z' } as never}
        onChange={vi.fn()}
        onPronounTagsChange={vi.fn()}
        onPrivacyChange={vi.fn()}
      />,
    );
    expect(container).toBeTruthy();
  });

  it('shows the spoken-languages field in Details, with the saved languages', () => {
    const { getByLabelText, getByText } = render(
      <BasicInfoTab
        formData={
          {
            first_name: '',
            last_name: '',
            chosen_name: '',
            pronouns: '',
            pronoun_tags: [],
            name_pronunciation: '',
            bio: '',
            location: '',
            date_of_birth: '',
            occupation: '',
            education: '',
            languages: ['de', 'sv'],
            privacy_settings: {},
            social_links: {},
          } as never
        }
        profile={{} as never}
        user={{ id: 'u1' } as never}
        onChange={vi.fn()}
        onPronounTagsChange={vi.fn()}
        onLanguagesChange={vi.fn()}
      />,
    );
    expect(getByLabelText('Languages I speak')).toBeTruthy();
    expect(getByText('German, Swedish')).toBeTruthy();
  });

  const base = {
    first_name: '',
    last_name: '',
    chosen_name: '',
    display_name: '',
    pronouns: '',
    pronoun_tags: [],
    name_pronunciation: '',
    bio: '',
    location: '',
    occupation: '',
    education: '',
    social_links: {},
  };
  const renderWith = (dob: string, age_visibility?: string) => {
    const onPrivacyChange = vi.fn();
    render(
      <BasicInfoTab
        formData={
          {
            ...base,
            date_of_birth: dob,
            privacy_settings: { profile_visibility: 'public', age_visibility },
          } as never
        }
        profile={{} as never}
        user={{ id: 'u1', email: 'x@y.z' } as never}
        onChange={vi.fn()}
        onPronounTagsChange={vi.fn()}
        onPrivacyChange={onPrivacyChange}
      />,
    );
    return { onPrivacyChange, box: screen.getByRole('checkbox', { name: /show my age/i }) };
  };

  it('keeps the age checkbox off and disabled without a date of birth', () => {
    const { box } = renderWith('', 'public');
    expect(box).toBeDisabled();
    expect(box).toHaveAttribute('aria-checked', 'false');
  });

  it('is off by default and writes age_visibility when ticked', () => {
    const { box, onPrivacyChange } = renderWith('1990-05-01');
    expect(box).not.toBeDisabled();
    expect(box).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(box);
    expect(onPrivacyChange).toHaveBeenCalledWith('age_visibility', 'public');
  });

  it('writes private when unticked', () => {
    const { box, onPrivacyChange } = renderWith('1990-05-01', 'public');
    expect(box).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(box);
    expect(onPrivacyChange).toHaveBeenCalledWith('age_visibility', 'private');
  });
});
