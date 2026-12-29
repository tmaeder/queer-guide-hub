import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { NewsSourcesManager } from '@/components/admin/NewsSourcesManager';
import { Link } from 'react-router';
import { useAdminShell } from '@/components/admin/shell/AdminShell';
import { Button } from '@/components/ui/button';

export default function AdminNewsSources() {
  const { effectiveRole } = useAdminShell();
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="News Sources"
        actions={
          effectiveRole === 'admin' && (
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/content/news_sources">Publishers &amp; podcast shows</Link>
            </Button>
          )
        }
        subtitle="Manage feeds and their publisher Organisations. Review ingestion health and link imported articles."
      />
      <NewsSourcesManager />
    </div>
  );
}
