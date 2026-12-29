import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router';
import { describe, expect, it } from 'vitest';
import { KnowledgeHeader } from '../KnowledgeHeader';

function HistoryControls() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="Current URL">{location.pathname + location.search}</output>
      <button onClick={() => navigate(-1)}>Back</button>
    </>
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/:locale?/knowledge/identity"
          element={<KnowledgeHeader section="identity" />}
        />
        <Route path="/:locale?/tags" element={<KnowledgeHeader section="terms" />} />
        <Route path="/:locale?/tags/health" element={<KnowledgeHeader section="health" />} />
        <Route
          path="/:locale?/tags/sex-relationships"
          element={<KnowledgeHeader section="sex-relationships" />}
        />
        <Route
          path="/:locale?/personalities"
          element={<KnowledgeHeader section="personalities" />}
        />
        <Route path="/:locale?/history" element={<KnowledgeHeader section="history" />} />
        <Route path="/:locale?/days" element={<KnowledgeHeader section="days" />} />
      </Routes>
      <HistoryControls />
    </MemoryRouter>,
  );
}

describe('Knowledge section navigation', () => {
  it('opens Sex & relationships in the same locale and restores glossary filters on Back', () => {
    renderAt('/de/tags?q=consent&view=list');
    fireEvent.click(screen.getByRole('link', { name: 'Sex & relationships' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/de/tags/sex-relationships');
    expect(screen.getByRole('link', { name: 'Sex & relationships' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/de/tags?q=consent&view=list');
  });
  it('opens Health in the same locale and restores the glossary filters on Back', () => {
    renderAt('/de/tags?q=care&view=list');
    fireEvent.click(screen.getByRole('link', { name: 'Health' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/de/tags/health');
    expect(screen.getByRole('link', { name: 'Health' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Health' })).toHaveClass(
      'bg-foreground',
      'text-background',
    );
    expect(screen.getByRole('link', { name: 'Health' })).not.toHaveClass('bg-swatch-navy');
    expect(screen.getByRole('link', { name: 'Identity' })).not.toHaveAttribute('aria-current');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/de/tags?q=care&view=list');
  });
  it('switches sections and restores the filtered URL through browser history', () => {
    renderAt('/tags?q=drag&view=list');
    const nav = screen.getByRole('navigation', { name: 'Knowledge sections' });
    expect(within(nav).getAllByRole('link')).toHaveLength(10);
    expect(within(nav).queryByRole('link', { name: 'Terms' })).not.toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('link', { name: 'Personalities' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/personalities');
    expect(screen.getByRole('link', { name: 'Personalities' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Identity' })).not.toHaveAttribute('aria-current');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/tags?q=drag&view=list');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Knowledge');
  });

  it('includes the history timeline as a section', () => {
    renderAt('/tags');
    fireEvent.click(screen.getByRole('link', { name: 'History' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/history');
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Identity' })).not.toHaveAttribute('aria-current');
  });

  it('connects the days calendar to Knowledge and marks it active', () => {
    renderAt('/de/history');
    const link = screen.getByRole('link', { name: 'Awareness days' });
    expect(link).toHaveAttribute('href', '/de/days');
    fireEvent.click(link);
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/de/days');
    expect(screen.getByRole('link', { name: 'Awareness days' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('keeps the locale when moving between the directories', () => {
    renderAt('/de/personalities?era=stonewall');
    expect(screen.getByRole('link', { name: 'Identity' })).toHaveAttribute(
      'href',
      '/de/knowledge/identity',
    );
    fireEvent.click(screen.getByRole('link', { name: 'Identity' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/de/knowledge/identity');
    expect(screen.getByRole('link', { name: 'Personalities' })).toHaveAttribute(
      'href',
      '/de/personalities',
    );
  });
});
