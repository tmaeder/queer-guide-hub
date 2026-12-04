import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SinglePage, SingleSection } from '@/components/transit/SinglePage';

describe('SinglePage', () => {
  it.each(['city', 'country', 'queer_village'])(
    'keeps %s photography before its title and destination details',
    (type) => {
      const { container } = render(
        <SinglePage
          type={type}
          layout="destination"
          title="Destination"
          headerMedia={
            <figure>
              <img src="/destination.jpg" alt="Destination view" />
            </figure>
          }
          action={<button>Plan trip</button>}
          body={<section>Places and local context</section>}
        />,
      );
      const photo = screen.getByRole('img', { name: 'Destination view' });
      const title = screen.getByRole('heading', { level: 1, name: 'Destination' });
      expect(photo.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(
        screen
          .getByRole('button', { name: 'Plan trip' })
          .compareDocumentPosition(screen.getByText('Places and local context')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(container.querySelector('article')).toContainElement(photo);
    },
  );

  it('renders the spine in the fixed order: title, summary, action, tags', () => {
    const { container } = render(
      <SinglePage
        type="venue"
        title="Südblock"
        tags={<span data-testid="tags">tags</span>}
        summary={<p>Open today 10:00-18:00</p>}
        action={<button>Find your way here</button>}
        body={<div data-testid="body" />}
      />,
    );
    const txt = container.textContent ?? '';
    // Decision facts sit directly above the verb; classification tags follow
    // it, so a long tag row cannot push the action down.
    expect(txt.indexOf('Südblock')).toBeLessThan(txt.indexOf('Open today'));
    expect(txt.indexOf('Open today')).toBeLessThan(txt.indexOf('Find your way here'));
    expect(txt.indexOf('Find your way here')).toBeLessThan(txt.indexOf('tags'));
    expect(screen.getByLabelText('Venue')).toBeInTheDocument();
  });

  it('keeps one product gallery and purchase action before the detail modules', () => {
    const { container } = render(
      <SinglePage
        type="marketplace"
        layout="product"
        title="Union Suit"
        headerMedia={<img src="/product.jpg" alt="Union Suit front" />}
        purchase={<a href="https://seller.example/product">Shop seller</a>}
        body={<p>Material and sizing</p>}
        rail={<p>Seller details</p>}
      />,
    );
    expect(screen.getAllByRole('img', { name: 'Union Suit front' })).toHaveLength(1);
    expect(screen.getByLabelText('Marketplace')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Shop seller' })).toHaveLength(1);
    const purchase = screen.getByRole('link', { name: 'Shop seller' });
    expect(
      purchase.compareDocumentPosition(screen.getByText('Material and sizing')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId('single-rail')).toContainElement(screen.getByText('Seller details'));
    expect(container.querySelector('article')).toContainElement(
      screen.getByRole('heading', { level: 1, name: 'Union Suit' }),
    );
  });

  it('draws a backdrop behind the masthead, hidden from assistive tech', () => {
    const { container } = render(
      <SinglePage type="city" title="Berlin" backdrop={<svg data-testid="art" />} body={<div />} />,
    );
    const layer = screen.getByTestId('single-backdrop');
    expect(layer).toHaveAttribute('aria-hidden');
    expect(layer.className).toMatch(/-z-10/);
    expect(layer.className).toMatch(/pointer-events-none/);
    // The masthead block must isolate, or -z-10 sinks under the page ground.
    expect(layer.parentElement?.className).toMatch(/\bisolate\b/);
    expect(container.querySelector('[data-testid="art"]')).not.toBeNull();
  });

  it('renders no backdrop layer when none is given', () => {
    render(<SinglePage type="city" title="Berlin" body={<div />} />);
    expect(screen.queryByTestId('single-backdrop')).toBeNull();
  });

  it('keeps the rail in the DOM on every breakpoint', () => {
    // "Every single works at 390px with the same modules in the same order,
    // stacked. No mobile-only cuts." A `hidden lg:block` rail would drop
    // content on a phone; the rail must reflow, not disappear.
    const { container } = render(
      <SinglePage type="city" title="Berlin" body={<div />} rail={<div data-testid="rail" />} />,
    );
    expect(screen.getByTestId('rail')).toBeInTheDocument();
    const aside = container.querySelector('aside')!;
    expect(aside.className).not.toMatch(/\bhidden\b/);
  });

  it('labels the rail with a stable hook, because `article aside` is not unique', () => {
    // e2e/singles.spec.ts asserts the rail reflows on a phone. It used to
    // locate it as `article aside`, which is ambiguous the moment a signed-in
    // reader's trip covers the destination: TripCoveringBanner is a second
    // <aside> in the same <article>. Strict mode then fails the assertion for
    // a reason that has nothing to do with the rail.
    render(
      <SinglePage type="city" title="Berlin" body={<div />} rail={<div data-testid="rail" />} />,
    );
    expect(screen.getByTestId('single-rail')).toBeInTheDocument();
  });

  it('prioritizes knowledge prose before supporting media and metadata', () => {
    const { container } = render(
      <SinglePage
        type="tag"
        layout="knowledge"
        title="Identity"
        reading={<p>Article text</p>}
        headerMedia={<p>Credited photograph</p>}
        rail={<p>Metadata</p>}
        body={<p>Related reading</p>}
      />,
    );
    const text = container.textContent ?? '';
    expect(text.indexOf('Article text')).toBeLessThan(text.indexOf('Credited photograph'));
    expect(text.indexOf('Credited photograph')).toBeLessThan(text.indexOf('Metadata'));
    const story = container.querySelector('.knowledge-bento-story');
    expect(story).toContainElement(screen.getByRole('heading', { name: 'Identity' }));
    expect(story).toContainElement(screen.getByText('Article text'));
  });

  it('keeps editorial media, reading, context and onward modules in document order', () => {
    const { container } = render(
      <SinglePage
        type="tag"
        layout="editorial"
        title="Consent"
        lead="Freely given agreement."
        headerMedia={<p>Credited photograph</p>}
        reading={<p>Published article</p>}
        readingTail={<p>Clinical context</p>}
        rail={<p>Related guides</p>}
        body={<p>Sources and exploration</p>}
      />,
    );
    const text = container.textContent ?? '';
    const blocks = [
      'Consent',
      'Freely given agreement.',
      'Credited photograph',
      'Published article',
      'Clinical context',
      'Related guides',
      'Sources and exploration',
    ];
    blocks
      .slice(1)
      .forEach((block, index) =>
        expect(text.indexOf(block)).toBeGreaterThan(text.indexOf(blocks[index])),
      );
    expect(container.querySelector('.knowledge-topic-hero')).toContainElement(
      screen.getByText('Credited photograph'),
    );
    expect(screen.getByTestId('single-rail')).toHaveClass('knowledge-topic-rail');
    expect(container.querySelector('.knowledge-bento-pack')).toBeNull();
  });

  it('omits the rail and footer entirely when not supplied', () => {
    const { container } = render(<SinglePage type="page" title="Terms" body={<div />} />);
    expect(container.querySelector('aside')).toBeNull();
  });
});

describe('SingleSection', () => {
  it('gives every module the same heading rank', () => {
    render(
      <SingleSection title="Hours" note="Kitchen closes earlier.">
        <div />
      </SingleSection>,
    );
    const h = screen.getByRole('heading', { level: 2 });
    expect(h.textContent).toBe('Hours');
    expect(h.className).toContain('font-display');
  });
});
