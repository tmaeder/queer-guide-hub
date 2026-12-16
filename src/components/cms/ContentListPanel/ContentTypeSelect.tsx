import { useNavigate } from 'react-router';
import { contentTypeRegistry } from '@/config/contentTypes';
import { getRouteMinRole } from '@/config/adminNavigation';
import { roleAtLeast, type EffectiveRole } from '@/config/adminRoles';
import { useAdminShell } from '@/components/admin/shell/AdminShell';

export function manageableContentTypes(role: EffectiveRole) {
  return Object.values(contentTypeRegistry)
    .filter((config) => roleAtLeast(role, getRouteMinRole(`/admin/content/${config.id}`)))
    .sort((a, b) => a.label.plural.localeCompare(b.label.plural));
}

export function ContentTypeSelect({ contentTypeId }: { contentTypeId?: string }) {
  const navigate = useNavigate();
  const { effectiveRole = 'none' } = useAdminShell();
  return (
    <label className="mb-4 flex items-center gap-2 text-sm">
      Content type
      <select
        className="max-w-full rounded-element border border-input bg-background px-3 py-2"
        value={contentTypeId ?? ''}
        onChange={(event) =>
          navigate(event.target.value ? `/admin/content/${event.target.value}` : '/admin/content')
        }
      >
        <option value="">All content</option>
        {manageableContentTypes(effectiveRole).map((config) => (
          <option key={config.id} value={config.id}>
            {config.label.plural}
          </option>
        ))}
      </select>
    </label>
  );
}
