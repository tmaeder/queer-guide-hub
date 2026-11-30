import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';
import { TagSoftLawSource } from '../TagSoftLawSource';
import type { TagLegalSourceRow } from '@/hooks/usePageFetchers';

/**
 * This card exists for its HEADING and its disclaimer, not for its layout.
 *
 * The Yogyakarta Principles are an expert restatement of existing human rights law,
 * adopted by a meeting of jurists rather than by any state or intergovernmental
 * body. Rendered under "Source of law" they would tell a reader a state had bound
 * itself to them, so the two assertions that matter are that the authority claim is
 * stated and that the legal heading is absent.
 */

const source = (over: Partial<TagLegalSourceRow> = {}): TagLegalSourceRow => ({
  id: 's1',
  source_type: 'soft_law',
  source_url: 'https://yogyakartaprinciples.org/wp-content/uploads/2017/11/A5_yogyakartaWEB-2.pdf',
  official_title: 'The Yogyakarta Principles plus 10',
  jurisdiction: null,
  adopted_year: 2017,
  instrument_status: null,
  claim_summary: 'Adopted on 10 November 2017 in Geneva.',
  verified_at: null,
  ...over,
});

describe('TagSoftLawSource', () => {
  it('renders nothing when there is no citation', () => {
    // The ProvenanceLine convention: a module with no data does not draw an empty
    // box. Most tags will never carry a soft-law row.
    const { container } = renderWithProviders(<TagSoftLawSource sources={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the citation with its title, link and adoption year', () => {
    renderWithProviders(<TagSoftLawSource sources={[source()]} />);
    const link = screen.getByRole('link', { name: /Yogyakarta Principles plus 10/ });
    expect(link).toHaveAttribute(
      'href',
      'https://yogyakartaprinciples.org/wp-content/uploads/2017/11/A5_yogyakartaWEB-2.pdf',
    );
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    expect(screen.getByText('2017')).toBeInTheDocument();
    expect(screen.getByText(/Adopted on 10 November 2017 in Geneva/)).toBeInTheDocument();
  });

  it('states that the principles are not directly enforceable', () => {
    // The load-bearing claim. Without it the card is a list of links under a
    // heading, and a reader cannot tell it apart from binding law.
    renderWithProviders(<TagSoftLawSource sources={[source()]} />);
    expect(screen.getByText(/adopted by legal experts, not by states/i)).toBeInTheDocument();
    expect(screen.getByText(/not directly enforceable/i)).toBeInTheDocument();
  });

  it('never renders the legal heading', () => {
    // The mislabel this card was built to prevent. Asserted as an absence AND with
    // the positive control that the card rendered at all — otherwise a component
    // that returned null would satisfy this just as well.
    renderWithProviders(<TagSoftLawSource sources={[source()]} />);
    expect(screen.getByText(/Guiding principles/i)).toBeInTheDocument();
    expect(screen.queryByText(/Source of law/i)).toBeNull();
  });

  it('does not render a jurisdiction even if a row somehow carries one', () => {
    // `tag_sources_public_requires_citation` forbids a jurisdiction on this type,
    // because 'INT' is the intergovernmental implication the type exists to deny. A
    // value here could only have arrived by a route the constraint does not cover,
    // and rendering it would launder exactly the wrong claim.
    renderWithProviders(<TagSoftLawSource sources={[source({ jurisdiction: 'INT' })]} />);
    expect(screen.queryByText(/International/i)).toBeNull();
    expect(screen.queryByText('INT')).toBeNull();
    // Positive control: the card did render.
    expect(screen.getByRole('link', { name: /Yogyakarta/ })).toBeInTheDocument();
  });

  it('skips a row missing its title or URL rather than drawing a bare link', () => {
    const { container } = renderWithProviders(
      <TagSoftLawSource sources={[source({ official_title: null })]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
