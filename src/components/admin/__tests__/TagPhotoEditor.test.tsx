/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { photoMock, proposalsMock, mutateAsync } = vi.hoisted(() => ({
  photoMock: vi.fn(),
  proposalsMock: vi.fn(),
  mutateAsync: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
// The upload widget talks to auth and storage; the paste field covers the URL.
vi.mock('@/components/ui/image-upload', () => ({ ImageUpload: () => null }));
vi.mock('@/hooks/useTagPhoto', async (orig) => {
  const actual = await orig<typeof import('@/hooks/useTagPhoto')>();
  return {
    ...actual,
    useTagPhoto: photoMock,
    useTagPhotoProposalCount: proposalsMock,
    useSaveTagPhoto: () => ({ mutateAsync, isPending: false }),
  };
});

import { TagPhotoEditor } from '../TagPhotoEditor';
import { missingPhotoFields } from '@/lib/tagPhoto';

const base = {
  id: 't1',
  slug: 'leather',
  name: 'Leather',
  is_adult: false,
  is_sensitive: false,
  image_url: null,
  image_alt: null,
  image_source: null,
  image_license: null,
  image_attribution: null,
  image_explicit: false,
};

function renderEditor() {
  return render(
    <MemoryRouter>
      <TagPhotoEditor tagId="t1" />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  photoMock.mockReset();
  proposalsMock.mockReset().mockReturnValue({ data: 0 });
  mutateAsync.mockReset().mockResolvedValue(undefined);
});

describe('missingPhotoFields', () => {
  it('names every field the database would refuse', () => {
    expect(
      missingPhotoFields({
        url: 'http://x',
        alt: '',
        source: 'editorial',
        license: '',
        attribution: ' ',
        explicit: false,
      }),
    ).toEqual(['https address', 'alt text', 'licence', 'credit']);
  });
});

describe('TagPhotoEditor', () => {
  it('adds a photo once the required fields are filled', async () => {
    photoMock.mockReturnValue({ data: base, isLoading: false });
    renderEditor();
    const add = screen.getByRole('button', { name: 'Add photo' });
    expect(add).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Or paste a photo address'), {
      target: { value: 'https://img.queer.guide/cms-media/a.webp' },
    });
    fireEvent.change(screen.getByLabelText('Alt text (required)'), {
      target: { value: 'Two people in leather jackets' },
    });
    fireEvent.change(screen.getByLabelText('Licence (required)'), {
      target: { value: 'CC BY 4.0' },
    });
    fireEvent.change(screen.getByLabelText('Credit (required)'), {
      target: { value: 'Jane Doe' },
    });
    expect(add).toBeEnabled();
    fireEvent.click(add);

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        url: 'https://img.queer.guide/cms-media/a.webp',
        alt: 'Two people in leather jackets',
        source: 'editorial',
        license: 'CC BY 4.0',
        attribution: 'Jane Doe',
        explicit: false,
      }),
    );
  });

  it('removes a photo only after confirmation', async () => {
    photoMock.mockReturnValue({
      data: {
        ...base,
        image_url: 'https://img.queer.guide/x.webp',
        image_alt: 'A flag',
        image_source: 'wikimedia',
        image_license: 'CC BY-SA 4.0',
        image_attribution: 'Someone',
      },
      isLoading: false,
    });
    renderEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    expect(mutateAsync).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(
      Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Remove photo')!,
    );
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith({ url: null }));
  });

  it('blocks stock sources on an adult term', () => {
    photoMock.mockReturnValue({
      data: {
        ...base,
        is_adult: true,
        image_url: 'https://img.queer.guide/x.webp',
        image_alt: 'A photo',
        image_source: 'pexels',
        image_license: 'Pexels License',
        image_attribution: 'Someone',
      },
      isLoading: false,
    });
    renderEditor();
    expect(screen.getByRole('alert')).toHaveTextContent(/cannot illustrate an adult/);
    // Explicit is only offered on adult terms.
    expect(screen.getByLabelText(/explicit sexual activity/)).toBeInTheDocument();
  });

  it('links to waiting suggestions', () => {
    photoMock.mockReturnValue({ data: base, isLoading: false });
    proposalsMock.mockReturnValue({ data: 2 });
    renderEditor();
    expect(screen.getByRole('link', { name: 'Review suggestions' })).toHaveAttribute(
      'href',
      '/admin/governance?mode=triage&queue=quality-tag',
    );
  });
});

describe('migration 99991797618464', () => {
  const sql = readFileSync(
    resolve(__dirname, '../../../../supabase/migrations/99991797618464_tag_photo_editor.sql'),
    'utf8',
  )
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');

  it('gates the RPC on admin and attributes the write', () => {
    expect(sql).toMatch(/security definer/);
    expect(sql).toMatch(/if not coalesce\(public\.has_role_jwt\('admin'\), false\) then\s+raise/);
    expect(sql).toMatch(/set_config\('app\.actor', 'user:'/);
    expect(sql).toMatch(/revoke all on function public\.tag_image_admin_set[^;]+from anon;/);
  });

  it('keeps the stock-on-adult rule while adding editorial', () => {
    expect(sql).toContain("''pexels'', ''unsplash'', ''editorial'')");
    // The vocabulary anchor names the four existing sources, so the stock rule
    // (pexels, unsplash only) is untouched.
    expect(sql).not.toMatch(/in \(''pexels'', ''unsplash'', ''editorial''\)\s*\n\s*and/);
  });

  it('stops the pipeline from re-adding a removed photo', () => {
    expect(sql).toMatch(/'state', 'data_unavailable',\s*'last_why', 'removed_by_editor'/);
  });
});
