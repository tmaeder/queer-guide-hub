/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';

const upload = vi.hoisted(() => vi.fn());
const remove = vi.hoisted(() => vi.fn());
vi.mock('@/lib/uploadImageToR2', () => ({ uploadImageToR2: upload, deletePublicImage: remove }));
vi.mock('@/hooks/useSecurityValidation', () => ({
  useSecurityValidation: () => ({ validateFileUpload: async () => ({ is_valid: true }) }),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    storage: {
      from: () => ({ upload: vi.fn(), getPublicUrl: () => ({ data: { publicUrl: '' } }) }),
    },
  },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

import { ImageUpload } from '../image-upload';

describe('ImageUpload', () => {
  it('shows only the current photo and keeps actions outside the image', () => {
    const onValueChange = vi.fn();
    const { getByAltText, getByText, queryByAltText, rerender } = render(
      <ImageUpload value="/first.jpg" onValueChange={onValueChange} />,
    );
    expect(getByAltText('Preview').getAttribute('src')).toBe('/first.jpg');
    expect(getByText('Replace').closest('button')?.type).toBe('button');
    rerender(<ImageUpload value="" onValueChange={onValueChange} />);
    expect(queryByAltText('Preview')).toBeNull();
  });

  it('renders', () => {
    const { container } = render(<ImageUpload value="" onValueChange={vi.fn()} />);
    expect(container).toBeTruthy();
  });
});

it('uploads public image bytes to R2 and returns its CDN URL', async () => {
  upload.mockResolvedValue('https://img.queer.guide/cms-media-u1/image.webp');
  const onValueChange = vi.fn();
  const { container } = render(<ImageUpload onValueChange={onValueChange} />);
  const file = new File(['photo'], 'photo.webp', { type: 'image/webp' });
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
  await waitFor(() =>
    expect(onValueChange).toHaveBeenCalledWith('https://img.queer.guide/cms-media-u1/image.webp'),
  );
  expect(upload).toHaveBeenCalledWith(file, 'cms-media');
});
