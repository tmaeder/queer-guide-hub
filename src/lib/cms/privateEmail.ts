import { untypedRpc } from '@/integrations/supabase/untyped';
import { PRIVATE_COLUMNS } from '@/integrations/supabase/privateColumns';

/**
 * Rows of venues / organizations / hotels come back without `email`: the API roles
 * cannot read it (see privateColumns.ts). Staff editors read it through
 * `admin_entity_email`; for anyone else the RPC refuses and the row stays as it was.
 */
export async function withPrivateEmail<T extends Record<string, unknown>>(
  table: string,
  row: T,
): Promise<T> {
  if (!PRIVATE_COLUMNS[table] || 'email' in row || typeof row.id !== 'string') return row;
  const { data, error } = await untypedRpc<string>('admin_entity_email', {
    p_table: table,
    p_id: row.id,
  });
  if (error) return row;
  return { ...row, email: data ?? null };
}
