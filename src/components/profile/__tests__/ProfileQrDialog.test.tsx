import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateQr } from '@/lib/redirects/qr';
import { ProfileQrDialog } from '../ProfileQrDialog';

vi.mock('@/lib/redirects/qr', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redirects/qr')>()),
  generateQr: vi.fn(async () => ({
    svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    png: 'data:image/png;base64,cXI=',
    jpg: 'data:image/jpeg;base64,cXI=',
  })),
}));

afterEach(() => {
  vi.mocked(generateQr).mockClear();
  vi.restoreAllMocks();
  localStorage.clear();
});

const renderDialog = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProfileQrDialog userId="user-1" username="sam" open onOpenChange={() => {}} />
    </QueryClientProvider>,
  );

describe('ProfileQrDialog', () => {
  it('encodes the @username URL and downloads PNG and SVG', async () => {
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    renderDialog();
    expect(await screen.findByRole('img', { name: /qr code/i })).toHaveAttribute(
      'src',
      'data:image/png;base64,cXI=',
    );
    expect(vi.mocked(generateQr).mock.calls[0][0]).toBe(`${window.location.origin}/u/sam?qr=1`);
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download SVG' }));
    expect(downloads).toEqual(['queer-guide-sam-qr.png', 'queer-guide-sam-qr.svg']);
  });

  it('defaults to the Queer Guide look, ignoring a corrupt saved style', async () => {
    localStorage.setItem('qg:profile-qr-style:user-1', '{"dots":"nonsense"}');
    renderDialog();
    await screen.findByRole('img', { name: /qr code/i });
    const style = vi.mocked(generateQr).mock.calls.at(-1)![1];
    expect(style).toMatchObject({
      dots: 'station',
      level: 'Q',
      markerCenters: ['#FF1F8F', '#FF1F8F', '#FF1F8F'],
    });
  });

  it('remembers a custom style and returns to the brand look', async () => {
    renderDialog();
    await screen.findByRole('img', { name: /qr code/i });
    fireEvent.click(screen.getByRole('button', { name: 'Customise' }));
    fireEvent.change(screen.getByLabelText('QR dots'), { target: { value: 'circle' } });
    await waitFor(() => expect(vi.mocked(generateQr).mock.calls.at(-1)?.[1].dots).toBe('circle'));
    expect(JSON.parse(localStorage.getItem('qg:profile-qr-style:user-1')!).dots).toBe('circle');
    fireEvent.click(screen.getByRole('button', { name: 'Queer Guide style' }));
    // The brand code was generated first and is served from cache.
    expect(screen.getByLabelText('QR dots')).toHaveValue('station');
    expect(localStorage.getItem('qg:profile-qr-style:user-1')).toBeNull();
  });
});
