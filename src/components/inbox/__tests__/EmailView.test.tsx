/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EmailView } from '../EmailView';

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

  it('lists attachment names and sizes without a download affordance', () => {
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
  });
});
