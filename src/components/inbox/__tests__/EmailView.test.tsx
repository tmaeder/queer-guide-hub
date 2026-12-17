/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EmailView } from '../EmailView';

const sign = vi.hoisted(() => vi.fn());
vi.mock('@/lib/privateImageStorage', () => ({ signPrivateImage: sign }));
vi.mock('../PdfPreview', () => ({
  default: ({ path }: { path: string }) => <div data-testid="pdf-preview">{path}</div>,
}));

describe('EmailView', () => {
  it('renders email', () => {
    const email = {
      id: 'e1',
      from_address: 'a@b.com',
      to_address: 'x@y.com',
      subject: 'Hello',
      body_html: '<p>hi</p>',
      body_text: 'hi',
      email_date: new Date().toISOString(),
      created_at: new Date().toISOString(),
      read: false,
      archived: false,
    } as never;
    const { container } = render(<EmailView email={email} />);
    expect(container).toBeTruthy();
  });

  it('opens domain-only email links on the external site', () => {
    const email = {
      subject: 'Links',
      body_html: [
        '<a href="outxout.com">Website</a>',
        '<a href="www.outxout.com/events?city=Zurich&amp;view=list#today">Events</a>',
        '<a href="https://example.com">Absolute</a>',
        '<a href="/settings">Settings</a>',
        '<a href="#details">Details</a>',
        '<a href="mailto:hello@example.com">Contact</a>',
        '<a href="javascript:alert(1)">Unsafe</a>',
      ].join(' '),
    } as never;
    render(<EmailView email={email} />);

    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      'https://outxout.com',
      'https://www.outxout.com/events?city=Zurich&view=list#today',
      'https://example.com',
      '/settings',
      '#details',
      'mailto:hello@example.com',
    ]);
    expect(screen.getByText('Unsafe').hasAttribute('href')).toBe(false);
  });

  it('lists metadata-only attachments without a download button', () => {
    const email = {
      id: 'e2',
      from_address: 'a@b.com',
      to_address: 'x@y.com',
      subject: 'Tickets',
      body_html: null,
      body_text: 'see attached',
      email_date: new Date().toISOString(),
      attachments: [{ filename: 'ticket.pdf', mimeType: 'application/pdf', size: 20480 }],
    } as never;
    render(<EmailView email={email} />);
    expect(screen.getByText('ticket.pdf')).toBeTruthy();
    expect(screen.getByText('20 KB')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button', { name: /download/i })).toBeNull();
    expect(screen.getByText(/were not stored/)).toBeTruthy();
  });

  it('downloads a stored attachment through a fresh signed link', async () => {
    sign.mockResolvedValue('https://img.queer.guide/private/mailbox-attachments/x?sig');
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const email = {
      id: 'e3',
      from_address: 'a@b.com',
      to_address: 'x@y.com',
      subject: 'Tickets',
      body_html: null,
      body_text: 'see attached',
      email_date: new Date().toISOString(),
      attachments: [
        { filename: 'ticket.pdf', mimeType: 'application/pdf', size: 20480, path: 'u/e3/0' },
      ],
    } as never;
    render(<EmailView email={email} />);
    expect(screen.queryByText(/were not stored/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Download/ }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(sign).toHaveBeenCalledWith('mailbox-attachments', 'u/e3/0', 300);
    expect(assign).toHaveBeenCalledWith(
      'https://img.queer.guide/private/mailbox-attachments/x?sig',
    );
    vi.unstubAllGlobals();
  });

  it('offers a preview for stored PDFs only and toggles it', async () => {
    const email = {
      id: 'e4',
      from_address: 'a@b.com',
      to_address: 'x@y.com',
      subject: 'Docs',
      body_html: null,
      body_text: 'attached',
      email_date: new Date().toISOString(),
      attachments: [
        { filename: 'ticket.pdf', size: 2048, path: 'u/e4/0' },
        { filename: 'photo.jpg', size: 2048, path: 'u/e4/1' },
        { filename: 'old.pdf', size: 2048 },
      ],
    } as never;
    render(<EmailView email={email} />);
    const previews = screen.getAllByRole('button', { name: /^Preview/ });
    expect(previews).toHaveLength(1);
    fireEvent.click(previews[0]!);
    expect((await screen.findByTestId('pdf-preview')).textContent).toBe('u/e4/0');
    expect(previews[0]!.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /^Hide preview/ }));
    expect(screen.queryByTestId('pdf-preview')).toBeNull();
  });
});
