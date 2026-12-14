/** @vitest-environment jsdom */
import { render as renderInDom, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/contribute/FeedbackForm', () => ({
  default: () => <div>feedback branch</div>,
}));
vi.mock('@/components/contribute/CorrectionForm', () => ({
  default: () => <div>correction branch</div>,
}));
vi.mock('@/components/contribute/AddSomethingBranch', () => ({
  default: () => <div>add branch</div>,
}));
vi.mock('@/components/contribute/ContactBranch', () => ({
  default: () => <div>contact branch</div>,
}));
vi.mock('@/hooks/useUserSubmissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useUserSubmissions')>()),
  useUserSubmissions: () => ({ data: [] }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }));

import { ContributeDialog } from '../ContributeDialog';

const render = (ui: React.ReactElement) => renderInDom(<MemoryRouter>{ui}</MemoryRouter>);

describe('ContributeDialog branch routing', () => {
  it.each([
    ['Report a problem or idea', 'feedback branch'],
    ['Fix something on this page', 'correction branch'],
    ['Add something new', 'add branch'],
    ['Contact the team', 'contact branch'],
  ])('opens %s from the chooser', async (buttonName, branchText) => {
    const user = userEvent.setup();
    render(<ContributeDialog mode="page" />);

    await user.click(screen.getByRole('button', { name: new RegExp(buttonName, 'i') }));
    expect(await screen.findByText(branchText)).toBeTruthy();
  });

  it('leads the root chooser with photo / file / link scanning', async () => {
    const user = userEvent.setup();
    render(<ContributeDialog mode="page" />);

    const buttons = screen.getAllByRole('button');
    expect(buttons[0].textContent).toMatch(/Add from a photo, file or link/i);
    await user.click(buttons[0]);
    expect(await screen.findByText('add branch')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(
      /Add from a photo, file or link/i,
    );
  });

  it('opens the contact branch directly for the durable /contact wrapper', async () => {
    render(<ContributeDialog mode="page" initialBranch="contact" />);
    expect(await screen.findByText('contact branch')).toBeTruthy();
  });
});
