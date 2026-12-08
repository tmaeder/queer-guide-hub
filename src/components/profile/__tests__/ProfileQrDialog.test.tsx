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
  it('encodes the profile URL and downloads PNG and SVG', async () => {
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
    expect(vi.mocked(generateQr).mock.calls[0][0]).toBe(`${window.location.origin}/user/user-1`);
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download SVG' }));
    expect(downloads).toEqual(['queer-guide-sam-qr.png', 'queer-guide-sam-qr.svg']);
  });

  it('remembers a valid custom style and ignores a corrupt saved one', async () => {
    localStorage.setItem('qg:profile-qr-style:user-1', '{"dots":"nonsense"}');
    renderDialog();
    await screen.findByRole('img', { name: /qr code/i });
    expect(vi.mocked(generateQr).mock.calls.at(-1)?.[1].dots).toBe('square');
    fireEvent.click(screen.getByRole('button', { name: 'Customise' }));
    fireEvent.change(screen.getByLabelText('QR dots'), { target: { value: 'circle' } });
    await waitFor(() => expect(vi.mocked(generateQr).mock.calls.at(-1)?.[1].dots).toBe('circle'));
    expect(JSON.parse(localStorage.getItem('qg:profile-qr-style:user-1')!).dots).toBe('circle');
  });
});
