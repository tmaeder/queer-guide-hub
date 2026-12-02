/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { GroupImageUpload } from '../GroupImageUpload';

const upload = vi.hoisted(() =>
  vi.fn().mockResolvedValue('https://img.queer.guide/group-images-u1/image.png'),
);

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/uploadImageToR2', () => ({ uploadImageToR2: upload }));

describe('GroupImageUpload', () => {
  it('renders', () => {
    const { container } = render(<GroupImageUpload onImagesChange={vi.fn()} />);
    expect(container).toBeTruthy();
  });

  it('uploads public group images to R2', async () => {
    const onImagesChange = vi.fn();
    const { container } = render(<GroupImageUpload onImagesChange={onImagesChange} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(onImagesChange).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledWith(expect.any(File), 'group-images');
    expect(onImagesChange).toHaveBeenCalledWith([
      'https://img.queer.guide/group-images-u1/image.png',
    ]);
  });
});
