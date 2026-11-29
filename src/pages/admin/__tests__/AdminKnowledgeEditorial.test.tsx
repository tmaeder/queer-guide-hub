import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
vi.mock('@/hooks/knowledge/useKnowledgeReviewIndex', () => ({
  useKnowledgeReviewIndex: () => ({
    data: {
      items: [{ entry: { id: 'pilot-entry', entity_type: 'unified_tags', entity_id: 'tag-id' } }],
    },
    isLoading: false,
  }),
}));
import AdminKnowledgeEditorial from '../AdminKnowledgeEditorial';
function Location() {
  const location = useLocation();
  return (
    <output>
      {location.pathname}
      {location.search}
    </output>
  );
}
function show(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/knowledge-editorial" element={<AdminKnowledgeEditorial />} />
        <Route path="*" element={null} />
      </Routes>
      <Location />
    </MemoryRouter>,
  );
}
describe('legacy knowledge editorial links', () => {
  it('opens the corresponding canonical record and its editorial tab', async () => {
    show('/admin/knowledge-editorial?entry=pilot-entry');
    expect(
      await screen.findByText('/admin/content/unified_tags?edit=tag-id&editorTab=editorial'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
  });
  it('takes collection bookmarks to the central knowledge queue', async () => {
    show('/admin/knowledge-editorial');
    expect(await screen.findByText('/admin?queue=knowledge-editorial')).toBeInTheDocument();
  });
});
