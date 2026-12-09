import { useState } from 'react';
import {
  Plus,
  FileText,
  Image as ImageIcon,
  ShieldCheck,
  IdCard,
  Trash2,
  Download,
  AlertTriangle,
  Clock,
  Lock,
} from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import {
  useTripDocuments,
  useDeleteDocument,
  openDocument,
  isEncryptedDocument,
  DocumentLockedError,
  type TripDocument,
  type DocType,
} from '@/hooks/useTripDocuments';
import { expiryStatus, expiryLabel, type ExpiryLevel } from '@/utils/docExpiry';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { openPendingWindow } from '@/lib/openPendingWindow';
import { useToast } from '@/hooks/use-toast';
import { AddDocumentDialog } from './AddDocumentDialog';
import { useBackupKey } from '@/hooks/useBackupKey';
import { BackupKeyUnlock } from '@/components/security/BackupKeyUnlock';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

interface Props {
  /** `null` for personal docs, a tripId for trip-attached docs. */
  tripId: string | null;
  /** Smaller heading + no surrounding heading when embedded in another section. */
  embedded?: boolean;
  /** Download/delete only — no new uploads (personal-docs deprecation). */
  readOnly?: boolean;
}

const ICON_BY_TYPE: Record<DocType, typeof FileText> = {
  passport: IdCard,
  id_card: IdCard,
  visa: ShieldCheck,
  vaccine: ShieldCheck,
  insurance: ShieldCheck,
  flight_ticket: FileText,
  hotel_voucher: FileText,
  event_ticket: FileText,
  other: FileText,
};

const EXPIRY_BADGE_VARIANT: Record<
  ExpiryLevel,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  ok: 'outline',
  warning: 'secondary',
  urgent: 'destructive',
  expired: 'destructive',
};

export function DocumentsList({ tripId, embedded = false, readOnly = false }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { data: docs, isLoading } = useTripDocuments(tripId);
  const remove = useDeleteDocument();

  const [addOpen, setAddOpen] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState<TripDocument | null>(null);
  // An encrypted document the member tried to open while the key was locked.
  const [unlockFor, setUnlockFor] = useState<TripDocument | null>(null);
  const backupKey = useBackupKey().status.data?.key ?? null;

  const handleDownload = async (doc: TripDocument) => {
    // Open the tab now, inside the click: Safari blocks a window.open() that
    // runs after the await below, because the click's user activation is gone.
    const pending = openPendingWindow();
    let url: string | null;
    try {
      url = await openDocument(doc, backupKey);
    } catch (err) {
      pending.close();
      if (err instanceof DocumentLockedError) {
        setUnlockFor(doc);
        return;
      }
      url = null;
    }
    if (!url) {
      pending.close();
      toast({
        title: t('docs.download.failedTitle', 'Could not open document'),
        description: t(
          'docs.download.failedDescription',
          'The link expired or the file is missing. Try uploading again.',
        ),
        variant: 'destructive',
      });
      return;
    }
    // Popup blocked or closed meanwhile: open the document in this tab instead.
    if (!pending.navigate(url)) window.location.assign(url);
  };

  const confirmDelete = () => {
    if (!deleteCandidate) return;
    const doc = deleteCandidate;
    setDeleteCandidate(null);
    remove.mutate(doc, {
      onSuccess: () => toast({ title: t('docs.delete.success', 'Document deleted') }),
      onError: (err) =>
        toast({
          title: t('docs.delete.failedTitle', 'Delete failed'),
          description: String(err),
          variant: 'destructive',
        }),
    });
  };

  return (
    <div>
      {!embedded && (
        <div className="flex items-center justify-between mb-4">
          <h6 className="text-base font-bold">
            {tripId === null
              ? t('docs.list.personalTitle', 'Personal documents')
              : t('docs.list.tripTitle', 'Trip documents')}
          </h6>
          {!readOnly && (
            <Button variant="brand" size="sm" onClick={() => setAddOpen(true)}>
              <Plus size={14} className="mr-1.5" />
              {t('docs.list.add', 'Add document')}
            </Button>
          )}
        </div>
      )}

      {embedded && !readOnly && (
        <div className="flex justify-end mb-2">
          <Button variant="ghost" size="sm" onClick={() => setAddOpen(true)}>
            <Plus size={14} className="mr-1.5" />
            {t('docs.list.add', 'Add document')}
          </Button>
        </div>
      )}

      {isLoading && (
        <div className="flex flex-col gap-2">
          {[1, 2].map((i) => (
            <Skeleton key={i} variant="rounded" height={68} />
          ))}
        </div>
      )}

      {!isLoading && (docs?.length ?? 0) === 0 && (
        <EmptyState
          icon={FileText}
          title={
            tripId === null
              ? t('docs.list.emptyPersonalTitle', 'No personal documents yet')
              : t('docs.list.emptyTripTitle', 'No trip documents yet')
          }
          description={t(
            'docs.list.emptyDescription',
            'Stored privately. PDF, JPG, PNG, HEIC, or WebP up to 25 MB.',
          )}
          primaryAction={
            readOnly
              ? undefined
              : {
                  label: t('docs.list.add', 'Add document'),
                  onClick: () => setAddOpen(true),
                  variant: 'brand',
                }
          }
        />
      )}

      {!isLoading && (docs?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-2">
          {(docs ?? []).map((doc) => {
            const Icon = ICON_BY_TYPE[doc.doc_type] ?? FileText;
            const status = expiryStatus(doc.expiry_date);
            const label = expiryLabel(status, t as never);
            const isImage = doc.mime_type?.startsWith('image/');

            return (
              <Card key={doc.id}>
                <CardContent>
                  <div className="flex items-center gap-4">
                    <div className="w-9 h-9 bg-muted flex items-center justify-center flex-shrink-0">
                      {isImage ? <ImageIcon size={16} /> : <Icon size={16} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-semibold">{doc.title}</p>
                        <Badge variant="secondary" className="capitalize">
                          {t(`docs.type.${doc.doc_type}`, doc.doc_type.replace('_', ' '))}
                        </Badge>
                        {isEncryptedDocument(doc) && (
                          <Badge variant="outline" className="inline-flex items-center gap-1">
                            <Lock size={12} aria-hidden />
                            {t('docs.list.encrypted', 'End-to-end encrypted')}
                          </Badge>
                        )}
                        {label && (
                          <Badge
                            variant={EXPIRY_BADGE_VARIANT[status.level]}
                            className="inline-flex items-center gap-1"
                          >
                            {status.level === 'expired' || status.level === 'urgent' ? (
                              <AlertTriangle size={12} />
                            ) : (
                              <Clock size={12} />
                            )}
                            {label}
                          </Badge>
                        )}
                      </div>
                      {doc.notes && (
                        <p className="text-13 text-muted-foreground mt-0.5">{doc.notes}</p>
                      )}
                      <p className="text-xs2 text-muted-foreground mt-0.5">
                        {t('docs.list.uploaded', 'Uploaded')}{' '}
                        {format(new Date(doc.created_at), 'MMM d, yyyy')}
                      </p>
                    </div>
                    <div className="flex items-center flex-shrink-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-11 w-11 p-0"
                        onClick={() => void handleDownload(doc)}
                        aria-label={t('docs.list.open', 'Open')}
                      >
                        <Download size={14} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-11 w-11 p-0 opacity-60 hover:opacity-100"
                        onClick={() => setDeleteCandidate(doc)}
                        aria-label={t('docs.list.delete', 'Delete')}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <AddDocumentDialog open={addOpen} onClose={() => setAddOpen(false)} tripId={tripId} />

      <Dialog open={!!unlockFor} onOpenChange={(open) => !open && setUnlockFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('docs.unlock.title', 'Unlock your backup key')}</DialogTitle>
            <DialogDescription>
              {t(
                'docs.unlock.body',
                'This document is end-to-end encrypted. Unlock your backup key on this device to open it.',
              )}
            </DialogDescription>
          </DialogHeader>
          <BackupKeyUnlock
            onUnlocked={() => {
              setUnlockFor(null);
              toast({
                title: t('docs.unlock.done', 'Unlocked. Open the document again.'),
              });
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteCandidate} onOpenChange={(open) => !open && setDeleteCandidate(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('docs.delete.title', 'Delete document?')}</DialogTitle>
            <DialogDescription>
              {t(
                'docs.delete.confirm',
                'This removes both the file and its metadata. You cannot undo this.',
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteCandidate(null)}>
              {t('docs.delete.cancel', 'Cancel')}
            </Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={remove.isPending}>
              {remove.isPending
                ? t('docs.delete.deleting', 'Deleting…')
                : t('docs.delete.confirmCta', 'Delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
