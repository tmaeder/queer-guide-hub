/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const state = vi.hoisted(() => ({
  upload: vi.fn(),
  convert: vi.fn(),
  photos: [] as unknown[],
  albums: [] as unknown[],
}));
vi.mock('heic-to/csp', () => ({ heicTo: state.convert }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: string | { defaultValue?: string }) =>
      typeof options === 'string' ? options : (options?.defaultValue ?? key),
  }),
}));

vi.mock('@/hooks/useUserPhotos', () => {
  const getSignedPhotoUrl = async (path: string) => `https://signed.test/${path}`;
  return {
    useUserPhotos: () => ({
      photos: state.photos,
      isLoading: false,
      uploadPhoto: { mutateAsync: state.upload, isPending: false },
      deletePhoto: {},
      updateCaption: {},
      movePhoto: {},
      getSignedPhotoUrl,
    }),
  };
});

vi.mock('@/hooks/usePhotoAlbums', () => {
  return {
    usePhotoAlbums: () => ({
      albums: state.albums,
      createAlbum: {},
      updateAlbum: {},
      deleteAlbum: {},
    }),
    useAlbumShares: () => ({ shares: [], addShare: {}, removeShare: {} }),
  };
});

import { PhotoGallery } from '../PhotoGallery';

describe('PhotoGallery', () => {
  beforeEach(() => {
    state.photos = [];
    state.albums = [];
    state.upload.mockReset().mockResolvedValue({});
    state.convert.mockReset().mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
    URL.createObjectURL = vi.fn(() => 'blob:photo-preview');
    URL.revokeObjectURL = vi.fn();
  });

  async function openUpload() {
    render(<PhotoGallery userId="u1" isOwnProfile />);
    await userEvent.click(screen.getByRole('button', { name: 'Add photo' }));
    return screen.getByLabelText('Choose Photo');
  }

  it('renders', async () => {
    await act(async () => {
      render(<PhotoGallery userId="u1" isOwnProfile={false} />);
    });
    expect(screen.queryByRole('button', { name: 'Add photo' })).not.toBeInTheDocument();
  });

  it.each(['image/heic', 'image/heif', ''])(
    'prepares iPhone photos (%s) before preview and upload',
    async (type) => {
      const input = await openUpload();
      const file = new File(['heic'], 'camera.HEIC', { type });
      fireEvent.change(input, { target: { files: [file] } });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Upload' })).toBeEnabled());
      expect(screen.getByAltText('Preview')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
      expect(state.upload).toHaveBeenCalledWith({
        file: expect.objectContaining({ name: 'camera.jpg', type: 'image/jpeg' }),
        caption: '',
        albumId: null,
      });
    },
  );

  it('keeps ordinary JPEG photos unchanged', async () => {
    const input = await openUpload();
    const file = new File(['jpeg'], 'photo.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Upload' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Upload' }));
    expect(state.convert).not.toHaveBeenCalled();
    expect(state.upload).toHaveBeenCalledWith({ file, caption: '', albumId: null });
  });

  it('shows a readable error when conversion fails instead of silently ignoring the photo', async () => {
    state.convert.mockRejectedValue(new Error('Invalid HEIC'));
    const input = await openUpload();
    fireEvent.change(input, { target: { files: [new File(['bad'], 'photo.heic')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't read this file/i);
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();
    expect(state.upload).not.toHaveBeenCalled();
  });

  it('blocks oversized photos before decoding', async () => {
    const input = await openUpload();
    const file = new File(['heic'], 'large.heic', { type: 'image/heic' });
    Object.defineProperty(file, 'size', { value: 16 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/max 15 MB/i);
    expect(state.convert).not.toHaveBeenCalled();
    expect(state.upload).not.toHaveBeenCalled();
  });

  it('does not restore a photo whose preparation finishes after Cancel', async () => {
    let complete!: (blob: Blob) => void;
    state.convert.mockImplementation(
      () =>
        new Promise<Blob>((resolve) => {
          complete = resolve;
        }),
    );
    const input = await openUpload();
    fireEvent.change(input, { target: { files: [new File(['heic'], 'photo.heic')] } });
    expect(await screen.findByRole('status')).toHaveTextContent('Preparing photo');
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();
    await waitFor(() => expect(state.convert).toHaveBeenCalled());
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => complete(new Blob(['jpeg'], { type: 'image/jpeg' })));
    await userEvent.click(screen.getByRole('button', { name: 'Add photo' }));
    expect(screen.queryByAltText('Preview')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();
  });

  it("shows unfiled photos first and a folder's photos when its chip is chosen", async () => {
    state.albums = [
      { id: 'a1', user_id: 'u1', name: 'Beach', visibility: 'friends', display_order: 0 },
    ];
    state.photos = [
      { id: 'p1', storage_path: 'u1/loose.jpg', caption: 'Loose', album_id: null },
      {
        id: 'p2',
        storage_path: 'u1/beach.jpg',
        caption: 'Sand',
        album_id: 'a1',
        content_labels: [],
      },
    ];
    render(<PhotoGallery userId="u1" isOwnProfile={false} />);
    expect(await screen.findByRole('button', { name: 'Loose' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sand' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Beach' }));
    expect(await screen.findByRole('button', { name: 'Sand' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Loose' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New folder' })).not.toBeInTheDocument();
  });

  it('dating context shows only dating folders, never loose photos', async () => {
    state.albums = [
      {
        id: 'd1',
        user_id: 'u1',
        name: 'Hot',
        visibility: 'matches',
        context: 'dating',
        display_order: 0,
      },
    ];
    state.photos = [
      { id: 'p1', storage_path: 'u1/loose.jpg', caption: 'Loose', album_id: null },
      {
        id: 'p2',
        storage_path: 'u1/hot.jpg',
        caption: 'Spicy',
        album_id: 'd1',
        content_labels: [],
      },
    ];
    render(<PhotoGallery userId="u1" isOwnProfile={false} context="dating" hideWhenEmpty />);
    expect(await screen.findByRole('button', { name: 'Spicy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Loose' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Photos' })).not.toBeInTheDocument();
  });

  it('dating context renders nothing for a visitor with no dating folders', async () => {
    state.photos = [{ id: 'p1', storage_path: 'u1/loose.jpg', caption: 'Loose', album_id: null }];
    const { container } = render(
      <PhotoGallery userId="u1" isOwnProfile={false} context="dating" hideWhenEmpty />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
