/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';

vi.mock('@/components/cms/media/MediaPickerDialog', () => ({ default: () => null }));

import { ImagesField } from '../ImagesField';

const field = { name: 'gallery', label: 'Gallery', type: 'images' } as never;

describe('ImagesField', () => {
  it('renders empty', () => {
    const { container } = render(<ImagesField field={field} value={[]} onChange={vi.fn()} />);
    expect(container).toBeTruthy();
  });
  it('sizes mixed photos proportionally and preserves their editing order', () => {
    const onChange = vi.fn();
    const value = ['https://x/portrait.jpg', 'https://x/landscape.jpg'];
    const { container, getByTitle } = render(
      <ImagesField field={field} value={value} onChange={onChange} />,
    );
    const [portrait, landscape] = Array.from(container.querySelectorAll('img'));
    for (const img of [portrait, landscape]) {
      Object.defineProperties(img, {
        naturalWidth: { value: img === portrait ? 400 : 1600 },
        naturalHeight: { value: 800 },
      });
      fireEvent.load(img);
    }
    const narrow = portrait.parentElement!.style;
    const wide = landscape.parentElement!.style;
    expect(parseFloat(narrow.flexBasis)).toBeGreaterThan(0);
    expect(parseFloat(wide.flexBasis)).toBe(4 * parseFloat(narrow.flexBasis));
    expect(Number(wide.flexGrow)).toBe(4 * Number(narrow.flexGrow));
    fireEvent.click(getByTitle('Move right'));
    expect(onChange).toHaveBeenCalledWith([...value].reverse());
  });
});
