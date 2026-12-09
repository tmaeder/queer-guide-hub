import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const calls = vi.hoisted(() => ({
  uploaded: [] as { path: string; body: Blob }[],
  inserted: [] as Record<string, unknown>[],
}));

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/privateImageStorage', () => ({
  uploadStoredFile: async (_b: string, path: string, body: Blob) => {
    calls.uploaded.push({ path, body });
  },
  signStoredFile: vi.fn(),
  deleteStoredFile: vi.fn(),
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: () => ({
    insert: (row: Record<string, unknown>) => {
      calls.inserted.push(row);
      return { select: () => ({ single: async () => ({ data: row, error: null }) }) };
    },
  }),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { useUploadDocument } from '../useTripDocuments';
import { decryptFile, importBackupKey, newBackupKeyBytes } from '@/lib/e2ee/backupKey';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const passport = () =>
  new File([new TextEncoder().encode('P<GBRDOE<<JANE')], 'passport.pdf', {
    type: 'application/pdf',
  });

beforeEach(() => {
  calls.uploaded.length = 0;
  calls.inserted.length = 0;
});

describe('vault upload', () => {
  it('encrypts a personal document in the browser when the backup key is unlocked', async () => {
    const key = await importBackupKey(newBackupKeyBytes());
    const { result } = renderHook(() => useUploadDocument(), { wrapper });
    await result.current.mutateAsync({
      file: passport(),
      title: 'Passport',
      doc_type: 'passport',
      trip_id: null,
      backupKey: key,
    });
    await waitFor(() => expect(calls.inserted).toHaveLength(1));
    const up = calls.uploaded[0].body;
    expect(up.type).toBe('application/octet-stream');
    const stored = new Uint8Array(await up.arrayBuffer());
    expect(new TextDecoder().decode(stored)).not.toContain('GBRDOE');
    const row = calls.inserted[0];
    expect(row.e2ee_version).toBe(1);
    expect(row.mime_type).toBe('application/pdf');
    const plain = await decryptFile(
      key,
      stored,
      row.e2ee_iv as string,
      row.e2ee_key as string,
      row.id as string,
    );
    expect(new TextDecoder().decode(plain)).toBe('P<GBRDOE<<JANE');
  });

  it('never encrypts a trip document, which trip members must open', async () => {
    const key = await importBackupKey(newBackupKeyBytes());
    const { result } = renderHook(() => useUploadDocument(), { wrapper });
    await result.current.mutateAsync({
      file: passport(),
      title: 'Visa',
      doc_type: 'visa',
      trip_id: 't1',
      backupKey: key,
    });
    expect(calls.inserted[0].e2ee_version).toBeNull();
    expect(calls.uploaded[0].body.type).toBe('application/pdf');
  });

  it('uploads plain when there is no unlocked key', async () => {
    const { result } = renderHook(() => useUploadDocument(), { wrapper });
    await result.current.mutateAsync({
      file: passport(),
      title: 'Passport',
      doc_type: 'passport',
      trip_id: null,
    });
    expect(calls.inserted[0].e2ee_version).toBeNull();
    expect(calls.inserted[0].e2ee_key).toBeNull();
  });
});
