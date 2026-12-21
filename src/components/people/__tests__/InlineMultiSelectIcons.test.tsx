import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { InlineMultiSelect } from '../FilterMenu';
import { ROLE_ICONS } from '@/lib/intimate/optionIcons';

describe('InlineMultiSelect icons', () => {
  it('renders an icon before each value that has one', () => {
    render(
      <InlineMultiSelect
        label="Role"
        values={['top', 'unknown']}
        selected={[]}
        onChange={() => {}}
        icons={ROLE_ICONS}
      />,
    );
    expect(screen.getByRole('button', { name: /top/i }).querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('button', { name: /unknown/i }).querySelector('svg')).toBeNull();
  });
});
