import { uploadStoredFile, signStoredFile, deleteStoredFile } from '@/lib/privateImageStorage';
/**
 * Document vault: travel paperwork in private storage.
 *
 * Two kinds, and copy must say which one a document is:
 *  - PERSONAL documents (trip_id IS NULL) uploaded while the member's backup
 *    key is unlocked are END-TO-END ENCRYPTED: a fresh file key per document,
 *    wrapped by the backup key (src/lib/e2ee/backupKey.ts). Storage holds only
 *    ciphertext; Queer Guide cannot open them. `e2ee_version` = 1.
 *  - Everything else (trip-attached documents, which trip members must be
 *    able to open, and personal documents uploaded without a backup key) is
 *    stored privately but NOT end-to-end encrypted: the service can read it.
 *
 * Layout:
 *   `trip-documents/{user_id}/{document_id}.{ext}` — file lives here.
 *   `trip_documents` table — metadata (title, doc_type, expiry, trip_id).
 *
 * Reads are mediated through signed URLs minted on demand (5-min TTL).
 * The bucket is private; storage RLS enforces user-folder ownership.
 *
 * Filtering: pass `tripId = null` for personal docs only (passport, ID),
 * a tripId for that trip's docs (visa, vouchers), or `undefined` to skip
 * the query.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { qk } from '@/lib/queryKeys';
import { decryptFile, encryptFile } from '@/lib/e2ee/backupKey';

/** What an encrypted object is stored as, whatever the original type. */
const CIPHERTEXT_MIME = 'application/octet-stream';

export type DocType =
  | 'passport'
  | 'id_card'
  | 'visa'
  | 'vaccine'
  | 'insurance'
  | 'flight_ticket'
  | 'hotel_voucher'
  | 'event_ticket'
  | 'other';

export interface TripDocument {
  id: string;
  user_id: string;
  trip_id: string | null;
  doc_type: DocType;
  title: string;
  storage_path: string;
  file_size_bytes: number | null;
  mime_type: string | null;
  expiry_date: string | null;
  country_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  /** 1 = end-to-end encrypted with the owner's backup key. */
  e2ee_version?: number | null;
  e2ee_key?: string | null;
  e2ee_iv?: string | null;
}

export const isEncryptedDocument = (doc: Pick<TripDocument, 'e2ee_version'>) =>
  doc.e2ee_version === 1;

/** The content type the STORED object has: ciphertext for encrypted documents. */
const storedMime = (doc: Pick<TripDocument, 'e2ee_version' | 'mime_type'>) =>
  isEncryptedDocument(doc) ? CIPHERTEXT_MIME : doc.mime_type;

const KEY = (userId: string | undefined, scope: 'personal' | 'trip', tripId?: string) =>
  qk.trip.documentsScoped(userId, scope, tripId);

/**
 * `tripId` semantics:
 *  - `null`  → personal docs (trip_id IS NULL)
 *  - string  → docs attached to that trip
 *  - `undefined` → no fetch
 */
export function useTripDocuments(tripId: string | null | undefined) {
  const { user } = useAuth();
  const scope: 'personal' | 'trip' = tripId === null ? 'personal' : 'trip';

  return useQuery({
    queryKey: KEY(user?.id, scope, tripId ?? undefined),
    enabled: !!user && tripId !== undefined,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<TripDocument[]> => {
      if (!user) return [];
      const q = supabase.from('trip_documents').select('*').order('expiry_date', {
        ascending: true,
        nullsFirst: false,
      });
      const { data, error } =
        tripId === null ? await q.is('trip_id', null) : await q.eq('trip_id', tripId!);
      if (error) throw error;
      return (data ?? []) as TripDocument[];
    },
  });
}

export interface UploadInput {
  file: File;
  title: string;
  doc_type: DocType;
  expiry_date?: string | null;
  trip_id?: string | null;
  country_id?: string | null;
  notes?: string | null;
  /**
   * The unlocked backup key. Given for a PERSONAL document, the file is
   * encrypted in the browser before upload. Ignored for trip documents, which
   * trip members must be able to open.
   */
  backupKey?: CryptoKey | null;
}

export function useUploadDocument() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: UploadInput): Promise<TripDocument> => {
      if (!user) throw new Error('not authenticated');

      // Pre-allocate the metadata id so the storage path matches.
      const id = crypto.randomUUID();
      const ext = input.file.name.split('.').pop()?.toLowerCase() ?? 'bin';
      const storagePath = `${user.id}/${id}.${ext}`;

      const tripId = input.trip_id ?? null;
      const encrypted =
        tripId === null && input.backupKey
          ? await encryptFile(input.backupKey, await input.file.arrayBuffer(), id)
          : null;
      const body = encrypted ? new Blob([encrypted.bytes], { type: CIPHERTEXT_MIME }) : input.file;
      await uploadStoredFile('trip-documents', storagePath, body);

      // Untyped: the e2ee_* columns are newer than the generated types
      // (migration 99991796837174).
      const { data, error } = await untypedFrom('trip_documents')
        .insert({
          e2ee_version: encrypted ? 1 : null,
          e2ee_key: encrypted?.wrappedKey ?? null,
          e2ee_iv: encrypted?.iv ?? null,
          id,
          user_id: user.id,
          trip_id: tripId,
          doc_type: input.doc_type,
          title: input.title,
          storage_path: storagePath,
          file_size_bytes: input.file.size,
          mime_type: input.file.type || null,
          expiry_date: input.expiry_date ?? null,
          country_id: input.country_id ?? null,
          notes: input.notes ?? null,
        })
        .select()
        .single();

      if (error) {
        // Roll back the upload so we don't leak orphan blobs.
        await deleteStoredFile('trip-documents', storagePath, body.type);
        throw error;
      }
      return data as unknown as TripDocument;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.trip.documentsFor(user?.id) });
    },
  });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (doc: TripDocument) => {
      // Storage first, then row — if row delete fails, the storage object is
      // gone but the next reload will still resolve cleanly (the row points
      // to a missing object, which the UI handles via a "missing file" state).
      // The reverse order would leave a row pointing at a deleted blob if the
      // storage call fails.
      await deleteStoredFile('trip-documents', doc.storage_path, storedMime(doc));

      const { error } = await supabase.from('trip_documents').delete().eq('id', doc.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.trip.documentsFor(user?.id) });
    },
  });
}

/**
 * Mint a 5-minute signed URL for downloading. The Storage bucket is
 * private — anonymous URLs never work. For an encrypted document this is the
 * CIPHERTEXT: use openDocument().
 */
export async function getDocumentDownloadUrl(doc: TripDocument): Promise<string | null> {
  return signStoredFile('trip-documents', doc.storage_path, storedMime(doc), 300).catch(() => null);
}

export class DocumentLockedError extends Error {
  constructor() {
    super('backup_key_locked');
  }
}

/**
 * A URL the browser can open. Plain documents: the signed URL. Encrypted
 * documents: fetched, decrypted here with the backup key, and handed back as
 * a same-origin blob: URL that is revoked after a minute. Throws
 * DocumentLockedError when the key is needed and not unlocked on this device.
 */
export async function openDocument(
  doc: TripDocument,
  backupKey: CryptoKey | null,
): Promise<string | null> {
  const url = await getDocumentDownloadUrl(doc);
  if (!url || !isEncryptedDocument(doc)) return url;
  if (!backupKey) throw new DocumentLockedError();
  const res = await fetch(url);
  if (!res.ok) return null;
  const plain = await decryptFile(
    backupKey,
    new Uint8Array(await res.arrayBuffer()),
    doc.e2ee_iv!,
    doc.e2ee_key!,
    doc.id,
  );
  const blobUrl = URL.createObjectURL(
    new Blob([plain], { type: doc.mime_type || 'application/octet-stream' }),
  );
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  return blobUrl;
}
