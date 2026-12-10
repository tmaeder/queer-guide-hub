/**
 * FlyerScanUpload — Camera/upload UI for flyer scanning.
 * Supports multiple files and document formats (images, PDFs, DOCX).
 * With `staging`, picked files are staged as flyers first: a flyer can collect
 * more pages (front + back) before it is scanned, and pages upload meanwhile.
 * Touch devices get two buttons: "Take photo" (camera) and "Choose files"
 * (photo library, PDFs, documents). A single input with `capture` set opened
 * the camera only, so phones could never upload an existing file.
 * Desktop: file picker with drag-and-drop.
 */

import { useRef, useState, useCallback } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Camera, Upload, AlertCircle, RotateCcw, FileText, Link2 } from '@/components/icons';
import { isAcceptedFile, MAX_FILE_SIZE_BYTES, MAX_PAGES_PER_SCAN } from '@/lib/fileExtractors';
import { useToast } from '@/hooks/use-toast';
import type { ScanState } from '@/hooks/useFlyerScan';
import type { StagingControls } from './stagingControls';
import { ConnectionNotice, ScanProgress, ScanStaging } from './ScanStaging';
import { MAX_UPLOAD_MB, type UploadError } from '@/lib/uploadErrors';

const ACCEPTED_TYPES =
  'image/*,.pdf,.docx,.doc,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

interface FlyerScanUploadProps {
  scanState: ScanState;
  error: UploadError | null;
  currentFileIndex: number;
  totalFiles: number;
  onFilesSelected: (files: File[]) => void;
  /** When provided, a link-paste field is shown above the dropzone. */
  onUrlSubmit?: (url: string) => void;
  onReset: () => void;
  /** Multi-page staging. Without it, picked files go straight to onFilesSelected. */
  staging?: StagingControls;
  children?: React.ReactNode;
}

export function FlyerScanUpload({
  scanState,
  error,
  currentFileIndex,
  totalFiles,
  onFilesSelected,
  onUrlSubmit,
  onReset,
  staging,
  children,
}: FlyerScanUploadProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [rejectionMessage, setRejectionMessage] = useState<string | null>(null);
  const [urlValue, setUrlValue] = useState('');
  /** Flyer the next picked file joins as a page; unset = a new flyer. */
  const targetGroupRef = useRef<string | undefined>(undefined);
  const { toast } = useToast();

  const submitUrl = useCallback(() => {
    const v = urlValue.trim();
    if (v && onUrlSubmit) onUrlSubmit(v);
  }, [urlValue, onUrlSubmit]);

  // Pointer type, not user agent: iPadOS reports a desktop UA.
  const isTouch =
    typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

  const handleFiles = useCallback(
    (fileList: FileList | File[], groupId?: string) => {
      const accepted: File[] = [];
      const unsupported: string[] = [];
      const oversized: string[] = [];

      for (const f of Array.from(fileList)) {
        if (!isAcceptedFile(f)) {
          unsupported.push(f.name);
          continue;
        }
        if (f.size > MAX_FILE_SIZE_BYTES) {
          oversized.push(f.name);
          continue;
        }
        accepted.push(f);
      }

      const parts: string[] = [];
      if (unsupported.length > 0) {
        parts.push(t('submission.errors.unsupportedTypeNamed', { names: unsupported.join(', ') }));
      }
      if (oversized.length > 0) {
        parts.push(
          t('submission.errors.fileTooLargeNamed', {
            names: oversized.join(', '),
            maxMb: MAX_UPLOAD_MB,
          }),
        );
      }
      const message = parts.length > 0 ? parts.join(' ') : null;
      setRejectionMessage(message);
      if (message) {
        toast({
          title: t('submission.errors.title'),
          description: message,
          variant: 'destructive',
        });
      }
      if (accepted.length === 0) return;
      if (!staging) {
        onFilesSelected(accepted);
        return;
      }
      const { overflow } = staging.onAddFiles(accepted, { groupId });
      if (overflow > 0) {
        toast({
          title: t('contribute.scan.tooManyPages', {
            max: MAX_PAGES_PER_SCAN,
            defaultValue: 'A flyer can have up to {{max}} pages.',
          }),
          description: t('contribute.scan.tooManyPagesBody', {
            count: overflow,
            defaultValue: '{{count}} pages were not added. Add them as another flyer.',
          }),
        });
      }
    },
    [onFilesSelected, staging, toast, t],
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const groupId = targetGroupRef.current;
    targetGroupRef.current = undefined;
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files, groupId);
    }
    e.target.value = '';
  };

  const openPicker = (kind: 'camera' | 'file', groupId?: string) => {
    targetGroupRef.current = groupId;
    (kind === 'camera' ? cameraInputRef : fileInputRef).current?.click();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  if (scanState === 'results' && children) {
    if (staging && staging.failedGroups > 0) {
      return (
        <div className="flex flex-col gap-4">
          <div role="status" className="flex items-start gap-2 rounded-element bg-muted px-4 py-2">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-destructive" />
            <p className="text-xs">
              {t('contribute.scan.partialFailure', {
                count: staging.failedGroups,
                defaultValue:
                  '{{count}} flyer could not be read. The items below are from the others.',
              })}
            </p>
          </div>
          {children}
        </div>
      );
    }
    return <>{children}</>;
  }

  if (scanState === 'error') {
    const errorCopy = error
      ? t(error.i18nKey, error.i18nValues ?? {})
      : t('submission.errors.uploadFailed');
    const showRetry = error ? error.retryable : true;
    const hasStaged = !!staging && staging.groups.length > 0;

    return (
      <Card>
        <CardContent>
          <div className="flex items-start gap-4">
            <AlertCircle size={20} className="shrink-0 mt-0.5 text-destructive" />
            <div className="flex-1">
              <p className="text-sm font-semibold mb-1">{t('submission.errors.title')}</p>
              <p className="text-xs text-muted-foreground whitespace-pre-line">{errorCopy}</p>
            </div>
            {showRetry && (
              <Button
                variant="outline"
                size="sm"
                onClick={staging ? staging.onRetry : onReset}
                style={{ alignItems: 'center' }}
                className="flex gap-1"
              >
                <RotateCcw size={14} />
                {t('submission.errors.retry')}
              </Button>
            )}
          </div>
          {(hasStaged || (staging && showRetry)) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {hasStaged && staging && (
                <Button variant="ghost" size="sm" onClick={staging.onBackToStaging}>
                  {t('contribute.scan.editPages', 'Edit pages')}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={onReset}>
                {t('contribute.scan.startOver', 'Start over')}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  const fileInputs = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_TYPES}
        multiple
        onChange={handleInputChange}
        className="hidden"
        data-testid="flyer-file-input"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleInputChange}
        className="hidden"
        data-testid="flyer-camera-input"
      />
    </>
  );

  if (staging && staging.groups.length > 0 && scanState === 'staging') {
    return (
      <>
        {fileInputs}
        <ScanStaging
          groups={staging.groups}
          isTouch={isTouch}
          restored={staging.restored}
          onAddPhoto={(groupId) => openPicker('camera', groupId)}
          onAddFile={(groupId) => openPicker('file', groupId)}
          onDropFiles={(files, groupId) => handleFiles(files, groupId)}
          onRemovePage={staging.onRemovePage}
          onRetryPage={staging.onRetryPage}
          onMerge={staging.onMerge}
          onSplit={staging.onSplit}
          onScan={staging.onScan}
          onReset={onReset}
        />
        {rejectionAlert(rejectionMessage)}
      </>
    );
  }

  if (
    staging &&
    staging.groups.length > 0 &&
    (scanState === 'uploading' || scanState === 'analyzing')
  ) {
    return (
      <ScanProgress
        groups={staging.groups}
        groupProgress={staging.groupProgress}
        connection={staging.connection}
      />
    );
  }

  if (scanState === 'uploading' || scanState === 'analyzing') {
    const progressText =
      totalFiles > 1
        ? t('contribute.scan.processing', {
            current: currentFileIndex + 1,
            total: totalFiles,
            defaultValue: 'Processing file {{current}} of {{total}}…',
          })
        : scanState === 'uploading'
          ? t('contribute.scan.uploading', 'Uploading…')
          : t('contribute.scan.analyzing', 'Reading the details…');
    const pct = ((currentFileIndex + (scanState === 'analyzing' ? 0.5 : 0)) / totalFiles) * 100;

    return (
      <Card>
        <CardContent>
          <div className="flex flex-col items-center gap-4 py-2">
            <TrackLoader size={32} label={progressText} />
            <p className="text-sm font-medium">{progressText}</p>
            {totalFiles > 1 && (
              <div className="w-full h-1 bg-muted rounded-badge overflow-hidden">
                <div
                  className="h-full bg-foreground transition-[width]"
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}
            {scanState === 'analyzing' && (
              <p className="text-xs text-muted-foreground">
                {t('contribute.scan.analyzingHint', 'This takes 5–10 seconds per file.')}
              </p>
            )}
            {staging && <ConnectionNotice connection={staging.connection} />}
          </div>
        </CardContent>
      </Card>
    );
  }

  const rejection = rejectionAlert(rejectionMessage);

  return (
    <div className="flex flex-col gap-4">
      {fileInputs}
      {isTouch ? (
        <div className="grid grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => openPicker('camera')}
            className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-container bg-foreground px-4 py-6 text-center text-background shadow-soft transition-shadow duration-fast hover:shadow-soft-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Camera size={24} aria-hidden="true" />
            <span className="text-sm font-bold">
              {t('contribute.scan.takePhoto', 'Take photo')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => openPicker('file')}
            className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-container bg-surface-container px-4 py-6 text-center shadow-soft transition-shadow duration-fast hover:shadow-soft-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Upload size={24} aria-hidden="true" />
            <span className="text-sm font-bold">
              {t('contribute.scan.chooseFiles', 'Choose files')}
            </span>
            <span className="text-2xs text-muted-foreground">
              {t('contribute.scan.formats', 'JPG, PNG, PDF, DOCX or TXT')}
            </span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => openPicker('file')}
          onDragOver={(e: React.DragEvent) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          data-testid="flyer-dropzone"
          className={`group/drop w-full rounded-container px-6 py-10 text-center shadow-soft transition-all duration-fast hover:bg-surface-container-high hover:shadow-soft-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background ${
            dragOver ? 'bg-surface-container-high ring-2 ring-ring' : 'bg-surface-container'
          }`}
        >
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-element bg-muted text-foreground transition-colors group-hover/drop:bg-foreground group-hover/drop:text-background">
              <Upload size={22} aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold">
                {t('contribute.scan.uploadTitle', 'Upload flyers, photos or documents')}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t('contribute.scan.uploadBody', 'Drag and drop here, or click to choose files.')}
              </p>
            </div>
            <p className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <FileText size={13} aria-hidden="true" className="shrink-0" />
              {t('contribute.scan.formats', 'JPG, PNG, PDF, DOCX or TXT')}
            </p>
          </div>
        </button>
      )}
      {rejection}
      {onUrlSubmit && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-border" />
            <span className="text-xs text-muted-foreground">{t('contribute.scan.or', 'or')}</span>
            <div className="h-px flex-1 bg-border" />
          </div>
          <div className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
            <div className="relative flex-1">
              <Link2
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="url"
                inputMode="url"
                value={urlValue}
                onChange={(e) => setUrlValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitUrl();
                  }
                }}
                placeholder={t(
                  'contribute.scan.linkPlaceholder',
                  'Paste a link: event page, Instagram, venue site, news',
                )}
                aria-label={t('contribute.scan.linkLabel', 'Paste a link to scan')}
                className="pl-10"
              />
            </div>
            <Button type="button" onClick={submitUrl} disabled={!urlValue.trim()}>
              {t('contribute.scan.scanLink', 'Scan link')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function rejectionAlert(message: string | null) {
  if (!message) return null;
  return (
    <div role="alert" aria-live="polite" className="flex items-start gap-2">
      <AlertCircle size={16} className="mt-0.5 shrink-0 text-destructive" />
      <p className="text-xs text-destructive">{message}</p>
    </div>
  );
}
