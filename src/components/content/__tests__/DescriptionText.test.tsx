/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/marketplace/MarketplacePriceHistory', () => ({
  MarketplacePriceHistory: () => null,
}));
import { DescriptionText } from '../DescriptionText';
import { MarketplaceContent, type MarketplaceListing } from '@/pages/MarketplaceItemDetail.parts';

const html = (text: string) => render(<DescriptionText text={text} />).container;

describe('DescriptionText', () => {
  it('shows plain text as text', () => {
    const box = html('First.\n\nSizes < 5 &amp; up');
    expect(box.textContent).toBe('First.\n\nSizes < 5 & up');
    expect(box.querySelectorAll('p')).toHaveLength(1);
  });

  it('renders formatting and never prints a tag', () => {
    const box = html(
      '<h1>Hours</h1><p>Open <strong>daily</strong>.</p><ul><li>Bar</li></ul><p></p>',
    );
    expect(box.textContent).not.toMatch(/[<>]/);
    expect(box.querySelector('strong')?.textContent).toBe('daily');
    expect(box.querySelector('li')?.textContent).toBe('Bar');
    // the page owns h1 and h2
    expect(box.querySelector('h1')).toBeNull();
    expect(box.querySelector('h3')?.textContent).toBe('Hours');
    expect(box.querySelectorAll('p')).toHaveLength(1);
  });

  it('passes bare paragraphs to the text renderer', () => {
    render(
      <DescriptionText text="<p>One</p><p>Two</p>">
        {(text) => <mark>{text}</mark>}
      </DescriptionText>,
    );
    expect(screen.getByText(/One\s+Two/).tagName).toBe('MARK');
  });

  it.each([
    '<p>x</p><script>alert(1)</script><b>y</b>',
    '<b>x</b><img src=x onerror=alert(1)>',
    '<a href="javascript:alert(1)">x</a><b>y</b>',
    '<a href=" jAvAsCrIpT:alert(1)">x</a><b>y</b>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a><b>y</b>',
    '<b onclick="alert(1)" style="position:fixed" id="root">x</b>',
    '<svg><script>alert(1)</script></svg><b>y</b>',
    '<iframe src="https://evil.example"></iframe><b>y</b>',
    '<form action="https://evil.example"><input name=q></form><b>y</b>',
    '<scr<script>ipt>alert(1)</script><b>y</b>',
    '&lt;img src=x onerror=alert(1)&gt;&lt;b&gt;y&lt;/b&gt;',
    '<img src=x onerror=alert(1)>',
  ])('drops active content: %s', (payload) => {
    const box = html(payload);
    expect(box.querySelector('script,img,svg,iframe,form,input,style')).toBeNull();
    for (const el of box.querySelectorAll('*')) {
      for (const { name, value } of el.attributes) {
        expect(name).not.toMatch(/^on|^style$|^id$/);
        if (name === 'href') expect(value).toMatch(/^(https?:|mailto:|tel:|\/|#)/);
      }
    }
  });

  it('keeps web links, marked as third-party', () => {
    const link = html(
      '<p>See <a href="https://example.org/x" target="_blank">the site</a></p>',
    ).querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://example.org/x');
    expect(link?.getAttribute('rel')).toBe('nofollow noopener');
  });
});

describe('MarketplaceContent', () => {
  const listing = {
    id: 'l1',
    images: [],
    shipping_available: false,
  } as unknown as MarketplaceListing;
  const show = (description: string, opening = '') =>
    render(
      <MarketplaceContent
        listing={{ ...listing, description } as MarketplaceListing}
        reviews={[]}
        opening={opening}
        onContentUpdated={() => {}}
      />,
    ).container;

  it('renders a stored rich-text description', () => {
    const box = show('<p>Elmar Kraushaar brings together <em>columns</em>.</p>');
    expect(box.textContent).toContain('brings together columns.');
    expect(box.textContent).not.toContain('<p>');
  });

  it('continues a plain description where the lead stopped', () => {
    expect(show('One. Two.', 'One.').textContent).toMatch(/Two\.$/);
    expect(show('One.', 'One.').textContent).toBe('');
  });
});
