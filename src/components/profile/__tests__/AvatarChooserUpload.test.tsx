/**
 * Guard for the reported bug "Profilbild nicht uploadbar" (iPhone Safari,
 * /settings/profile, 2026-12-09).
 *
 * Two defects sat on the upload affordance:
 *
 *  1. The file input was `className="hidden"` (`display: none`) inside a
 *     wrapping <label>, relying on implicit label activation. iOS Safari does
 *     not reliably forward a label tap to a `display:none` file input, and this
 *     was the ONLY file input in the app with no `ref.click()` behind it — every
 *     other `hidden` one (BrandUploadField, AddPersonalityDialog, MessageInput,
 *     ImportExportMenu) is opened programmatically. It now overlays the label at
 *     `opacity-0`, so the tap lands on the input itself.
 *
 *  2. The dropzone had `border-dashed border-muted-foreground` with no
 *     border-WIDTH class. `src/index.css` sets `border-width: 0` on `*` in
 *     @layer base, so the dashed edge rendered at zero width — invisible. A
 *     dropzone's edge IS the component, which is one of the three borders the
 *     de-caging pass keeps.
 *
 * Asserted behaviourally where possible: a source-text check cannot tell a live
 * affordance from a dead one.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import path from 'node:path';

vi.mock('@bigheads/core', () => ({
  BigHead: (_p: unknown) => <div data-testid="bighead" />,
}));
vi.mock('react-easy-crop', () => ({
  default: (_p: unknown) => <div data-testid="cropper" />,
}));
vi.mock('@/lib/uploadImageToR2', () => ({
  uploadImageToR2: vi.fn(async () => 'https://img.queer.guide/avatars/x.webp'),
}));
vi.mock('@/lib/imageCrop', async (orig) => ({
  ...(await orig<typeof import('@/lib/imageCrop')>()),
  cropToAvatarBlob: vi.fn(async () => new Blob(['x'], { type: 'image/webp' })),
}));
const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}));
vi.mock('@/components/profile/AvatarDisplay', () => ({
  AvatarDisplay: (_p: unknown) => <div data-testid="avatar-display" />,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

import { AvatarChooser } from '../AvatarChooser';

const SRC = readFileSync(path.resolve(__dirname, '../AvatarChooser.tsx'), 'utf8');
/** The className on the dropzone <label> that wraps the file input. */
const DROPZONE_CLASS = /<label className="([^"]*border-dashed[^"]*)"/.exec(SRC)?.[1] ?? '';

async function openUploadTab() {
  const user = userEvent.setup();
  render(<AvatarChooser email="a@b.c" onSave={vi.fn()} />);
  await user.click(screen.getByRole('tab', { name: /upload/i }));
  return user;
}

/** The dropzone's file input, once the upload tab is open. */
async function fileInput() {
  return await waitFor(() => {
    const el = document.querySelector('input[type="file"]') as HTMLInputElement | null;
    expect(el).not.toBeNull();
    return el!;
  });
}

beforeEach(() => {
  toast.mockClear();
  // jsdom has no object-URL support.
  if (!URL.createObjectURL) {
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:x', writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: () => {}, writable: true });
  }
});

describe('AvatarChooser upload affordance', () => {
  it('positive control: the upload tab mounts a file input', async () => {
    await openUploadTab();
    await waitFor(() => expect(document.querySelector('input[type="file"]')).not.toBeNull());
  });

  // Defect 1. `display:none` is what iOS Safari refuses to activate from a
  // label tap. The input must stay rendered and hit-testable.
  it('does not hide the file input with display:none', async () => {
    await openUploadTab();
    const input = await fileInput();
    expect(input.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(getComputedStyle(input).display).not.toBe('none');
  });

  // The whole point of the overlay: the input itself covers the dropzone, so a
  // tap anywhere on it reaches the input and no label forwarding is needed.
  it('overlays the dropzone so the tap lands on the input itself', async () => {
    await openUploadTab();
    const input = await fileInput();
    expect(input.className).toMatch(/\babsolute\b/);
    expect(input.className).toMatch(/\binset-0\b/);
    expect(input.className).toMatch(/\bopacity-0\b/);
    // An absolutely-positioned overlay needs a positioned ancestor, or it
    // escapes the dropzone and covers whatever is above it.
    expect(DROPZONE_CLASS).toMatch(/\brelative\b/);
  });

  // Defect 2. `border-dashed` + a colour with no width is invisible, because
  // index.css zeroes border-width on `*`.
  it('gives the dashed dropzone a visible border width', () => {
    expect(DROPZONE_CLASS).toMatch(/border-dashed/);
    expect(DROPZONE_CLASS).toMatch(/(^|\s)border(\s|$)|\bborder-(2|4|8)\b|\bborder-\[[\d.]+px\]/);
  });

  // A width alone is NOT enough, which is only visible in a browser: an
  // UNLAYERED de-caging rule in index.css forces
  // `border-color: transparent !important` on everything carrying `border`,
  // excepting only `border-input`, `border-track-ring` and `.transit-marker`.
  // Measured on prod: `border border-dashed border-muted-foreground` computes to
  // 1px rgba(0,0,0,0) — a width with nothing to see. jsdom applies no Tailwind,
  // so the token is asserted here and the computed colour was verified live.
  it('uses a border colour the de-caging rule does not blank', () => {
    expect(DROPZONE_CLASS).toMatch(/\bborder-input\b/);
    expect(DROPZONE_CLASS).not.toMatch(/\bborder-muted-foreground\b/);
  });

  // The input keeps its accessible name from the wrapping label's text, which
  // is the only name it has — it carries no aria-label of its own.
  it('keeps the file input labelled by the dropzone text', async () => {
    await openUploadTab();
    await waitFor(() => expect(screen.getByText(/choose a photo/i)).toBeTruthy());
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.closest('label')).not.toBeNull();
  });

  // Selecting a file must move the panel into the crop step; this is the path
  // the reporter could not complete.
  it('advances to the cropper once a file is chosen', async () => {
    await openUploadTab();
    const input = await fileInput();
    const file = new File(['img'], 'a.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByTestId('cropper')).toBeTruthy());
    expect(toast).not.toHaveBeenCalled();
  });
});
