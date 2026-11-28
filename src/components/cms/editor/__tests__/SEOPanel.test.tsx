/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SEOPanel } from '../SEOPanel';
import { cmsPagesContentType } from '@/config/contentTypes/page';

describe('SEOPanel', () => {
  it('previews the effective values from the unsaved form, not a sidecar', () => {
    render(
      <SEOPanel
        config={cmsPagesContentType}
        data={{ title: 'Privacy', slug: 'privacy', meta_title: '', excerpt: 'How we use data' }}
      />,
    );
    const preview = screen.getByTestId('seo-preview');
    expect(preview.textContent).toContain('Privacy');
    expect(preview.textContent).toContain('How we use data');
    expect(preview.textContent).toContain('queer.guide/privacy');
    expect(screen.queryByText(/Save the item first/)).toBeNull();
  });

  it('prefers the meta fields when set and jumps to the tab that owns them', () => {
    const jump = vi.fn();
    render(
      <SEOPanel
        config={cmsPagesContentType}
        data={{ title: 'Privacy', slug: 'privacy', meta_title: 'Privacy policy', meta_description: 'Desc' }}
        onJumpToGroup={jump}
      />,
    );
    expect(screen.getByTestId('seo-preview').textContent).toContain('Privacy policy');
    fireEvent.click(screen.getByRole('button', { name: /Edit search title/ }));
    expect(jump).toHaveBeenCalledWith('seo');
  });
});
