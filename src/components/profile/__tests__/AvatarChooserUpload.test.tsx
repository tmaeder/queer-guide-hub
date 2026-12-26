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
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

vi.mock('@bigheads/core', () => ({
  BigHead: (_p: unknown) => <div data-testid="bighead" />,
}));
vi.mock('react-easy-crop', () => ({
  default: ({
    image,
    rotation,
    zoom,
    onCropAreaChange,
    mediaProps,
    initialCroppedAreaPixels,
    onInteractionStart,
  }: {
    image: string;
    rotation: number;
    zoom: number;
    initialCroppedAreaPixels?: { x: number; y: number; width: number; height: number };
    onInteractionStart?: () => void;
    onCropAreaChange: (
      area: unknown,
      pixels: { x: number; y: number; width: number; height: number },
    ) => void;
    mediaProps: { onError: () => void };
  }) => (
    <div
      data-testid="cropper"
      data-image={image}
      data-rotation={rotation}
      data-zoom={zoom}
      data-initial={initialCroppedAreaPixels ? JSON.stringify(initialCroppedAreaPixels) : ''}
    >
      <button onClick={onInteractionStart}>Drag photo</button>
      <button onClick={() => onCropAreaChange({}, { x: 10, y: 20, width: 200, height: 200 })}>
        Finish crop
      </button>
      <button onClick={mediaProps.onError}>Image error</button>
    </div>
  ),
}));
vi.mock('@/lib/uploadImageToR2', () => ({
  uploadImageToR2: vi.fn(async () => 'https://img.queer.guide/avatars/x.webp'),
}));
vi.mock('@/lib/imageCrop', async (orig) => ({
  ...(await orig<typeof import('@/lib/imageCrop')>()),
  cropToAvatarBlob: vi.fn(async () => new Blob(['x'], { type: 'image/webp' })),
  // jsdom never decodes images; a fixed 1000×1000 photo stands in.
  loadImage: vi.fn(async () => ({ naturalWidth: 1000, naturalHeight: 1000 })),
}));
const mockCheckPhoto = vi.fn(
  async (
    _b: Blob,
  ): Promise<{ explicit: boolean; explicitScore: number; face: boolean | null }> => ({
    explicit: false,
    explicitScore: 0,
    face: null,
  }),
);
const mockFindFace = vi.fn(
  async (_img: unknown): Promise<{ x: number; y: number; width: number; height: number } | null> =>
    null,
);
vi.mock('@/lib/photoCheck', () => ({
  preloadPhotoCheck: vi.fn(async () => ({})),
  checkPhoto: (b: Blob) => mockCheckPhoto(b),
  findLargestFace: (img: unknown) => mockFindFace(img),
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

import { cropToAvatarBlob } from '@/lib/imageCrop';
import { uploadImageToR2 } from '@/lib/uploadImageToR2';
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
  vi.clearAllMocks();
  Object.defineProperty(URL, 'createObjectURL', { value: vi.fn(() => 'blob:x'), writable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), writable: true });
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

describe('AvatarChooser photo editor', () => {
  async function choosePhoto(onSave = vi.fn()) {
    const view = render(<AvatarChooser email="a@b.c" onSave={onSave} />);
    const input = await fileInput();
    fireEvent.change(input, {
      target: { files: [new File(['img'], 'photo.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByTestId('cropper');
    return view;
  }

  it('opens photo upload by default', () => {
    render(<AvatarChooser email="a@b.c" onSave={vi.fn()} />);
    expect(screen.getByRole('tab', { name: /upload/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('rotates and zooms the preview, then resets both', async () => {
    await choosePhoto();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } });
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-rotation', '90');
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-zoom', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-rotation', '0');
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-zoom', '1');
  });

  it('starts framed on the detected face and can re-center on it', async () => {
    mockFindFace.mockResolvedValueOnce({ x: 600, y: 200, width: 110, height: 110 });
    await choosePhoto();
    const framed = JSON.stringify({ x: 555, y: 165, width: 200, height: 200 });
    await waitFor(() =>
      expect(screen.getByTestId('cropper')).toHaveAttribute('data-initial', framed),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-initial', '');
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Center on face' }));
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-rotation', '0');
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-initial', framed);
  });

  it('does not move the photo when the face is found after the user started dragging', async () => {
    let resolveFace!: (box: { x: number; y: number; width: number; height: number }) => void;
    mockFindFace.mockReturnValueOnce(new Promise((r) => (resolveFace = r)));
    await choosePhoto();
    fireEvent.click(screen.getByRole('button', { name: 'Drag photo' }));
    resolveFace({ x: 600, y: 200, width: 110, height: 110 });
    await screen.findByRole('button', { name: 'Center on face' });
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-initial', '');
  });

  it('keeps a drag that starts the moment the editor appears', async () => {
    // The drag lands right after the editor is in the DOM, before React has run
    // its passive effects. Resetting the "touched" flag there forgot the drag.
    let resolveFace!: (box: { x: number; y: number; width: number; height: number }) => void;
    mockFindFace.mockReturnValueOnce(new Promise((r) => (resolveFace = r)));
    let dragged = false;
    const observer = new MutationObserver(() => {
      const drag = screen.queryByRole('button', { name: 'Drag photo' });
      if (!drag || dragged) return;
      dragged = true;
      drag.click();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    await choosePhoto();
    observer.disconnect();
    expect(dragged).toBe(true);
    resolveFace({ x: 600, y: 200, width: 110, height: 110 });
    await screen.findByRole('button', { name: 'Center on face' });
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-initial', '');
  });

  it('offers no face button when no face is found', async () => {
    await choosePhoto();
    await waitFor(() => expect(mockFindFace).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Center on face' })).not.toBeInTheDocument();
  });

  it('zooms with the minus and plus buttons within 1 to 6', async () => {
    await choosePhoto();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-zoom', '1.1');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-zoom', '1');
  });

  it('waits for crop coordinates and uploads the rotated crop on save', async () => {
    const onSave = vi.fn();
    await choosePhoto(onSave);
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish crop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        avatarUrl: 'https://img.queer.guide/avatars/x.webp',
        avatarConfig: null,
        avatarType: 'upload',
      }),
    );
    expect(cropToAvatarBlob).toHaveBeenCalledWith(
      'blob:x',
      { x: 10, y: 20, width: 200, height: 200 },
      90,
    );
    expect(uploadImageToR2).toHaveBeenCalledWith(expect.any(Blob), 'avatars');
    await waitFor(() => expect(screen.queryByTestId('cropper')).not.toBeInTheDocument());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('labels an explicit-looking photo instead of refusing it', async () => {
    const onSave = vi.fn();
    mockCheckPhoto.mockResolvedValueOnce({ explicit: true, explicitScore: 0.9, face: true });
    await choosePhoto(onSave);
    fireEvent.click(screen.getByRole('button', { name: 'Finish crop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          avatarUrl: 'https://img.queer.guide/avatars/x.webp#qg-labels=porn&qg-face=1',
        }),
      ),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('uploads unlabelled when the photo check itself fails (never a blocker)', async () => {
    const onSave = vi.fn();
    mockCheckPhoto.mockRejectedValueOnce(new Error('no WebGL'));
    await choosePhoto(onSave);
    fireEvent.click(screen.getByRole('button', { name: 'Finish crop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({ avatarUrl: 'https://img.queer.guide/avatars/x.webp' }),
      ),
    );
  });

  it('keeps the crop available when profile persistence fails', async () => {
    await choosePhoto(vi.fn().mockResolvedValue(false));
    fireEvent.click(screen.getByRole('button', { name: 'Finish crop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save photo' })).toBeEnabled());
    expect(screen.getByTestId('cropper')).toBeInTheDocument();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it('cancels without uploading and releases the source image', async () => {
    const onSave = vi.fn();
    await choosePhoto(onSave);
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(uploadImageToR2).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('replaces a photo, resets edits and releases the previous source', async () => {
    vi.mocked(URL.createObjectURL)
      .mockReturnValueOnce('blob:first')
      .mockReturnValueOnce('blob:second');
    await choosePhoto();
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Change photo'), {
      target: { files: [new File(['next'], 'next.png', { type: 'image/png' })] },
    });
    await waitFor(() =>
      expect(screen.getByTestId('cropper')).toHaveAttribute('data-rotation', '0'),
    );
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-zoom', '1');
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:first'));
    expect(screen.getByRole('button', { name: 'Save photo' })).toBeDisabled();
  });

  it('keeps edits when the upload fails', async () => {
    vi.mocked(uploadImageToR2).mockRejectedValueOnce(new Error('Upload unavailable'));
    const onSave = vi.fn();
    await choosePhoto(onSave);
    fireEvent.click(screen.getByRole('button', { name: 'Finish crop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Upload unavailable' }),
      ),
    );
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('cropper')).toBeInTheDocument();
  });

  it('releases the source image when the editor closes', async () => {
    const view = await choosePhoto();
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('recovers from unreadable images without uploading', async () => {
    await choosePhoto();
    fireEvent.click(screen.getByRole('button', { name: 'Image error' }));
    expect(screen.queryByTestId('cropper')).not.toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
    expect(uploadImageToR2).not.toHaveBeenCalled();
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('editing the current profile photo', () => {
  const currentUrl = 'https://img.queer.guide/avatars/current.webp';
  const currentPhoto = new Blob(['current photo'], { type: 'image/webp' });

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, blob: async () => currentPhoto }));
  });

  it('only offers editing when a current picture exists', () => {
    render(<AvatarChooser email="a@b.c" onSave={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Edit current photo' })).not.toBeInTheDocument();
  });

  it('opens the crop on each profile launch without restarting after cancel', async () => {
    const onSave = vi.fn();
    const photoEditor = (launchKey: string) => (
      <StrictMode>
        <AvatarChooser
          email="a@b.c"
          currentUrl={currentUrl}
          openCurrentPhotoKey={launchKey}
          onSave={onSave}
        />
      </StrictMode>
    );
    const view = render(photoEditor('first-click'));
    await screen.findByTestId('cropper');
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(screen.queryByTestId('cropper')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    view.rerender(photoEditor('second-click'));
    await screen.findByTestId('cropper');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('opens the crop when clicking the current thumbnail from another tab', async () => {
    const user = userEvent.setup();
    render(<AvatarChooser email="a@b.c" currentUrl={currentUrl} onSave={vi.fn()} />);
    await user.click(screen.getByRole('tab', { name: 'Create' }));
    expect(fetch).not.toHaveBeenCalled();
    const thumbnail = screen.getByTestId('avatar-display');
    expect(screen.getByRole('button', { name: 'Edit current photo' })).toContainElement(thumbnail);
    await user.click(thumbnail);
    await screen.findByTestId('cropper');
    expect(screen.getByRole('tab', { name: 'Upload' })).toHaveAttribute('aria-selected', 'true');
  });

  it('loads archived storage photos from their displayed R2 mirror', async () => {
    const legacyUrl = 'https://project.supabase.co/storage/v1/object/public/avatars/old.webp';
    const mirroredUrl =
      'https://img.queer.guide/r/aHR0cHM6Ly9wcm9qZWN0LnN1cGFiYXNlLmNvL3N0b3JhZ2UvdjEvb2JqZWN0L3B1YmxpYy9hdmF0YXJzL29sZC53ZWJw';
    vi.mocked(fetch).mockImplementation(
      async (input) =>
        ({
          ok: input === mirroredUrl,
          blob: async () => currentPhoto,
        }) as Response,
    );
    render(<AvatarChooser email="a@b.c" currentUrl={legacyUrl} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit current photo' }));
    await screen.findByTestId('cropper');
    expect(fetch).toHaveBeenCalledWith(mirroredUrl, {
      credentials: 'omit',
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    });
    expect(toast).not.toHaveBeenCalled();
  });

  it('loads, crops and saves the current picture without selecting a file', async () => {
    const onSave = vi.fn();
    render(<AvatarChooser email="a@b.c" currentUrl={currentUrl} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit current photo' }));
    await screen.findByTestId('cropper');
    expect(fetch).toHaveBeenCalledWith(currentUrl, {
      credentials: 'omit',
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    });
    expect(URL.createObjectURL).toHaveBeenCalledWith(currentPhoto);
    expect(screen.getByTestId('cropper')).toHaveAttribute('data-image', 'blob:x');
    expect(uploadImageToR2).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish crop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save photo' }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        avatarUrl: 'https://img.queer.guide/avatars/x.webp',
        avatarConfig: null,
        avatarType: 'upload',
      }),
    );
    expect(cropToAvatarBlob).toHaveBeenCalledWith(
      'blob:x',
      { x: 10, y: 20, width: 200, height: 200 },
      90,
    );
  });

  it('cancels current-photo edits without saving or uploading', async () => {
    const onSave = vi.fn();
    render(<AvatarChooser email="a@b.c" currentUrl={currentUrl} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit current photo' }));
    await screen.findByTestId('cropper');
    fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
    expect(screen.getByRole('button', { name: 'Edit current photo' })).toBeEnabled();
    expect(onSave).not.toHaveBeenCalled();
    expect(uploadImageToR2).not.toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it.each(['HTTP error', 'non-image response', 'network error'])(
    'keeps the current picture and allows retry after %s',
    async (failure) => {
      if (failure === 'HTTP error')
        vi.mocked(fetch).mockResolvedValueOnce({ ok: false } as Response);
      if (failure === 'non-image response')
        vi.mocked(fetch).mockResolvedValueOnce({
          ok: true,
          blob: async () => new Blob(['html'], { type: 'text/html' }),
        } as Response);
      if (failure === 'network error') vi.mocked(fetch).mockRejectedValueOnce(new Error('Offline'));
      const onSave = vi.fn();
      render(<AvatarChooser email="a@b.c" currentUrl={currentUrl} onSave={onSave} />);
      fireEvent.click(screen.getByRole('button', { name: 'Edit current photo' }));
      await waitFor(() =>
        expect(toast).toHaveBeenCalledWith(
          expect.objectContaining({
            description: "Couldn't load current photo. Try again.",
            variant: 'destructive',
          }),
        ),
      );
      expect(screen.queryByTestId('cropper')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Edit current photo' })).toBeEnabled();
      expect(onSave).not.toHaveBeenCalled();
      expect(uploadImageToR2).not.toHaveBeenCalled();
    },
  );

  it('aborts loading when the editor closes without creating a leaked image URL', async () => {
    let requestSignal: AbortSignal | undefined;
    vi.mocked(fetch).mockImplementationOnce((_input, options) => {
      requestSignal = options?.signal as AbortSignal;
      return new Promise((_resolve, reject) =>
        requestSignal!.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        ),
      );
    });
    const view = render(<AvatarChooser email="a@b.c" currentUrl={currentUrl} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit current photo' }));
    expect(screen.getByRole('button', { name: 'Edit current photo' })).toBeDisabled();
    view.unmount();
    expect(requestSignal?.aborted).toBe(true);
    await waitFor(() => expect(URL.createObjectURL).not.toHaveBeenCalled());
    expect(toast).not.toHaveBeenCalled();
  });
});

// The cropper's runtime <style> injection is blocked by the site CSP; without
// its stylesheet the crop area is unpositioned, unmasked and drags badly.
describe('cropper stylesheet', () => {
  it('bundles react-easy-crop.css and turns off runtime injection', () => {
    expect(SRC).toMatch(/^import 'react-easy-crop\/react-easy-crop\.css';$/m);
    expect(SRC).toMatch(/^\s+disableAutomaticStylesInjection$/m);
  });
});
