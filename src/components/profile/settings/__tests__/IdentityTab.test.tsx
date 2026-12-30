/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

// These independent preference editors own their query providers and tests.
vi.mock('@/components/cultural/HankySignalSettings', () => ({
  HankySignalSettings: () => <div>Hanky signals editor</div>,
}));
vi.mock('@/components/cultural/MyLinesSettings', () => ({
  MyLinesSettings: () => <div>Visual culture editor</div>,
}));

import { IdentityTab } from '../IdentityTab';

describe('IdentityTab', () => {
  it('renders', () => {
    const { container } = render(
      <MemoryRouter>
        <IdentityTab
          formData={
            {
              gender_identity: '',
              sexual_orientation: '',
              chosen_family_status: '',
              disability_status: '',
              neurodivergent_status: '',
              identity_flags: [],
              coming_out_status: { family: '', friends: '', work: '', public: '' },
            } as never
          }
          onChange={vi.fn()}
          onComingOutChange={vi.fn()}
          onFlagsChange={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });
});
