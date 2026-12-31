import { useNavigate } from 'react-router';
import { contentTypeRegistry } from '@/config/contentTypes';
import { menuContentTypes } from '@/config/contentTypeMap';
import { getRouteMinRole } from '@/config/adminNavigation';
import { roleAtLeast, type EffectiveRole } from '@/config/adminRoles';
import { useAdminShell } from '@/components/admin/shell/AdminShell';

function manageableContentTypes(role: EffectiveRole, currentId?: string) {
  const current = currentId && contentTypeRegistry[currentId];
  const options =
    current && !menuContentTypes.includes(current)
      ? [...menuContentTypes, current]
      : menuContentTypes;
  return options
    .filter((config) => roleAtLeast(role, getRouteMinRole(`/admin/content/${config.id}`)))
    .sort((a, b) => a.label.plural.localeCompare(b.label.plural));
}

export function ContentTypeSelect({ contentTypeId }: { contentTypeId?: string }) {
  const navigate = useNavigate();
  const { effectiveRole = 'none' } = useAdminShell();
  return (
    <label className="flex min-w-0 max-w-full items-center gap-2 text-sm font-medium">
      Content type
      <select
        className="h-11 min-w-0 max-w-full rounded-element border border-input bg-background px-4 py-2"
        value={contentTypeId ?? ''}
        onChange={(event) =>
          navigate(event.target.value ? `/admin/content/${event.target.value}` : '/admin/content')
        }
      >
        <option value="">All content</option>
        {manageableContentTypes(effectiveRole, contentTypeId).map((config) => (
          <option key={config.id} value={config.id}>
            {config.label.plural}
          </option>
        ))}
      </select>
    </label>
  );
}
