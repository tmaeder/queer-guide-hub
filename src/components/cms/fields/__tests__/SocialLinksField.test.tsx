/**
 * @vitest-environment jsdom
 */
import { useState } from 'react';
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

const mediaField = {
  name: 'social_links',
  type: 'social_links',
  group: 'details',
  label: 'Social',
  personalityMedia: true,
} as const;

function ControlledMediaField({
  initial,
  onChange,
}: {
  initial: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <SocialLinksField
      field={mediaField}
      value={value}
      onChange={(next) => {
        const links = next as Record<string, string>;
        setValue(links);
        onChange(links);
      }}
    />
  );
}

it('preserves metadata on the same resource but clears both when the resource changes', () => {
  const onChange = vi.fn();
  const initial = {
    media_1: 'https://youtu.be/abcdefghijk',
    media_title_1: 'Film name',
    media_kind_1: 'trailer',
  };
  render(<ControlledMediaField initial={initial} onChange={onChange} />);
  const equivalent = 'https://www.youtube.com/watch?v=abcdefghijk&si=example';
  fireEvent.change(screen.getByDisplayValue(initial.media_1), { target: { value: equivalent } });
  expect(onChange).toHaveBeenLastCalledWith({ ...initial, media_1: equivalent });
  const changed = 'https://youtu.be/12345678901';
  fireEvent.change(screen.getByDisplayValue(equivalent), { target: { value: changed } });
  expect(onChange).toHaveBeenLastCalledWith({ media_1: changed });
  expect(screen.getByRole('checkbox', { name: 'Movie trailer' })).not.toBeChecked();
  expect(screen.getByLabelText('YouTube playlist or video title')).toHaveValue('');
  fireEvent.change(screen.getByDisplayValue(changed), { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith({});
});

it('does not reuse orphan metadata or create a normalized duplicate by adding or editing', () => {
  const onChange = vi.fn();
  const existing = 'https://youtu.be/abcdefghijk';
  const initial = {
    media_1: existing,
    media_title_1: 'Legacy unmarked video',
    media_title_2: 'Orphan title',
    media_kind_2: 'trailer',
    media_kind_5: 'trailer',
  };
  render(<ControlledMediaField initial={initial} onChange={onChange} />);
  const field = screen.getByLabelText('Playlist or video URL');
  const duplicate = 'https://www.youtube.com/watch?v=abcdefghijk&si=test';
  fireEvent.change(field, { target: { value: duplicate } });
  expect(screen.getByRole('button', { name: 'Add video' })).toBeDisabled();
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(onChange).not.toHaveBeenCalled();
  const newUrl = 'https://youtu.be/12345678901';
  fireEvent.change(field, { target: { value: newUrl } });
  fireEvent.click(screen.getByRole('button', { name: 'Add video' }));
  const valid = { media_1: existing, media_title_1: initial.media_title_1, media_2: newUrl };
  expect(onChange).toHaveBeenLastCalledWith(valid);
  expect(
    screen
      .getAllByRole('checkbox', { name: 'Movie trailer' })
      .every((box) => !(box as HTMLInputElement).checked),
  ).toBe(true);
  onChange.mockClear();
  fireEvent.change(screen.getByDisplayValue(newUrl), { target: { value: duplicate } });
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('This media is already listed.');
  expect(screen.getByDisplayValue(newUrl)).toBeInTheDocument();
});
