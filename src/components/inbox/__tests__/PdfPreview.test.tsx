/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => {
  const render = vi.fn(() => ({ cancel: vi.fn(), promise: Promise.resolve() }));
  const getPage = vi.fn(async () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    render,
  }));
  const destroy = vi.fn(async () => undefined);
  const getDocument = vi.fn(() => ({
    promise: Promise.resolve({ numPages: 3, getPage }),
    destroy,
  }));
  return { render, getPage, destroy, getDocument, sign: vi.fn() };
});
vi.mock('pdfjs-dist', () => ({ getDocument: h.getDocument, GlobalWorkerOptions: {} }));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/assets/pdf.worker.js' }));
vi.mock('@/lib/privateImageStorage', () => ({ signPrivateImage: h.sign }));

import PdfPreview from '../PdfPreview';

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('PdfPreview', () => {
  it('draws the signed file to a canvas without XFA and pages through it', async () => {
    h.sign.mockResolvedValue('https://img.queer.guide/private/mailbox-attachments/x?sig');
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46])));
    vi.stubGlobal('fetch', fetchMock);
    const { container, unmount } = render(<PdfPreview path="u/e/0" filename="ticket.pdf" />);

    await waitFor(() => expect(h.render).toHaveBeenCalledTimes(1));
    expect(h.sign).toHaveBeenCalledWith('mailbox-attachments', 'u/e/0', 300);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://img.queer.guide/private/mailbox-attachments/x?sig',
    );
    expect(h.getDocument).toHaveBeenCalledWith(expect.objectContaining({ enableXfa: false }));
    expect(h.getPage).toHaveBeenCalledWith(1);
    // Canvas only: no text or link layer from the file.
    expect(container.querySelector('canvas')).toBeTruthy();
    expect(container.querySelector('a')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    await waitFor(() => expect(h.getPage).toHaveBeenCalledWith(2));
    unmount();
    expect(h.destroy).toHaveBeenCalled();
  });

  it('says so when the file cannot be loaded', async () => {
    h.sign.mockResolvedValue('https://img.queer.guide/private/x');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 403 })),
    );
    render(<PdfPreview path="u/e/0" filename="ticket.pdf" />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(h.getDocument).not.toHaveBeenCalled();
  });
});
