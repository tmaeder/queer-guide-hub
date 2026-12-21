import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DatingToggle } from '../DatingToggle';

const navigate = vi.fn();
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => navigate }));

describe('DatingToggle onToggle', () => {
  it('switches in place instead of navigating to /meet', () => {
    const onToggle = vi.fn();
    render(
      <MemoryRouter>
        <DatingToggle on={false} onToggle={onToggle} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: /Dating/ }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });
});
