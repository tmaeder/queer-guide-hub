/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SocialLinksField } from '../SocialLinksField';

const field = { name: 'social', label: 'Social', type: 'social_links' } as never;

describe('SocialLinksField', () => {
  it('renders empty', () => {
    const { container } = render(<SocialLinksField field={field} value={{}} onChange={vi.fn()} />);
    expect(container).toBeTruthy();
  });
  it('renders with values', () => {
    const { container } = render(
      <SocialLinksField
        field={field}
        value={{ twitter: 'https://twitter.com/x' }}
        onChange={vi.fn()}
      />,
    );
    expect(container).toBeTruthy();
  });
  it('stores an empty object when the final link is removed', () => {
    const onChange = vi.fn();
    render(
      <SocialLinksField
        field={field}
        value={{ instagram: 'https://instagram.com/example' }}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove Instagram' }));
    expect(onChange).toHaveBeenCalledWith({});
  });
});

it('adds trailers without replacing YouTube channels or previous media', () => {
  const onChange = vi.fn();
  const links = {
    youtube: 'https://youtube.com/@example',
    media_1: 'https://youtu.be/abcdefghijk',
  };
  render(
    <SocialLinksField
      field={{
        name: 'social_links',
        type: 'social_links',
        group: 'details',
        label: 'Social',
        personalityMedia: true,
      }}
      value={links}
      onChange={onChange}
    />,
  );
  const url = 'https://www.youtube.com/watch?v=12345678901';
  fireEvent.change(screen.getByLabelText('Playlist or video URL'), { target: { value: url } });
  fireEvent.click(screen.getByRole('button', { name: 'Add video' }));
  expect(onChange).toHaveBeenCalledWith({ ...links, media_2: url });
});

it('keeps media titles paired with their links and removes both together', () => {
  const onChange = vi.fn();
  const value = {
    media_1: 'https://youtu.be/abcdefghijk',
    media_title_1: 'Example film',
    media_kind_1: 'trailer',
    youtube: 'https://youtube.com/@channel',
  };
  render(
    <SocialLinksField
      field={{
        name: 'social_links',
        type: 'social_links',
        group: 'details',
        label: 'Social',
        personalityMedia: true,
      }}
      value={value}
      onChange={onChange}
    />,
  );
  const checkbox = screen.getByRole('checkbox', { name: 'Movie trailer' });
  expect(checkbox).toBeChecked();
  fireEvent.click(checkbox);
  expect(onChange.mock.lastCall?.[0]).not.toHaveProperty('media_kind_1');
  fireEvent.change(screen.getByDisplayValue(value.media_1), {
    target: { value: 'https://youtu.be/12345678901' },
  });
  expect(onChange.mock.lastCall?.[0]).not.toHaveProperty('media_kind_1');
  fireEvent.change(screen.getByDisplayValue('Example film'), { target: { value: 'Updated film' } });
  expect(onChange).toHaveBeenCalledWith({ ...value, media_title_1: 'Updated film' });
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove YouTube' })[0]);
  expect(onChange).toHaveBeenLastCalledWith({ youtube: value.youtube });
});
