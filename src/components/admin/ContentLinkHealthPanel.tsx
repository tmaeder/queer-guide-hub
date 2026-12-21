import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { AdminSimpleTable, type AdminSimpleColumn } from '@/components/admin/primitives/AdminSimpleTable';
import { AdminTableSkeleton } from '@/components/admin/primitives/AdminLoading';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type LinkCheck = Database['public']['Functions']['admin_content_link_status']['Returns'][number];

const statuses: Record<string, string> = {
  all: 'All statuses',
  suspicious: 'Suspicious destination',
  needs_property_page: 'Needs property page',
  ok: 'Working',
  redirected: 'Redirected',
  gone_404: 'Page gone',
  dns_dead: 'DNS failure',
  ssl_error: 'TLS failure',
  blocked_403_429: 'HTTP 403 or 429',
  blocked_access: 'Access blocked',
  blocked_robots: 'Excluded by robots.txt',
  timeout: 'Timed out',
  unknown: 'Undetermined',
  unsafe: 'Unsupported URL',
};

const columns: readonly AdminSimpleColumn<LinkCheck>[] = [
  { key: 'record', header: 'Record', render: row => `${row.entity_type} · ${row.entity_id}` },
  { key: 'field', header: 'Field', render: row => row.field },
  { key: 'status', header: 'Status', render: row => `${statuses[row.link_status] ?? row.link_status}${row.suspicious ? ' · Suspicious' : ''}` },
  { key: 'destination', header: 'Destination', render: row => row.final_url ?? '—', cellClassName: 'max-w-64 break-all' },
  { key: 'checked', header: 'Checked', render: row => row.last_checked_at ? new Date(row.last_checked_at).toLocaleString() : '—' },
];

export function ContentLinkHealthPanel() {
  const [status, setStatus] = useState('all');
  const query = useQuery({
    queryKey: ['admin-content-link-status', status],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_content_link_status',
        status === 'all' ? {} : { p_status: status });
      if (error) throw error;
      return data;
    },
  });

  return (
    <div className="space-y-4">
      <Select value={status} onValueChange={setStatus}>
        <SelectTrigger className="w-56" aria-label="Filter by link status">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(statuses).map(([value, label]) => (
            <SelectItem key={value} value={value}>{label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {query.isPending ? <AdminTableSkeleton /> : query.isError ? (
        <p role="alert">Link status could not be loaded.</p>
      ) : (
        <AdminSimpleTable
          caption="Content link status"
          columns={columns}
          rows={query.data ?? []}
          rowKey={row => `${row.entity_type}:${row.entity_id}:${row.field}:${row.link_status}`}
          emptyNoun="links"
        />
      )}
    </div>
  );
}
