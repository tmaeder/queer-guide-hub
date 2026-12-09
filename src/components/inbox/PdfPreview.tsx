import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight } from '@/components/icons';
import { signPrivateImage } from '@/lib/privateImageStorage';

// Same-origin worker: the CSP allows worker-src 'self' only.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Preview of a stored mail attachment. The PDF comes from a stranger, so it is
 * only ever drawn to a canvas: no text or annotation layer (links in the file
 * are not clickable), no XFA forms, no PDF scripting (pdf.js only runs it in
 * its separate sandbox, which is not loaded), and the file is never opened as a
 * page.
 */
export default function PdfPreview({ path, filename }: { path: string; filename: string }) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let loading: ReturnType<typeof pdfjs.getDocument> | null = null;
    (async () => {
      const url = await signPrivateImage('mailbox-attachments', path, 300);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`attachment fetch ${response.status}`);
      const data = new Uint8Array(await response.arrayBuffer());
      if (cancelled) return;
      loading = pdfjs.getDocument({ data, enableXfa: false });
      const loaded = await loading.promise;
      if (!cancelled) setDoc(loaded);
    })().catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      void loading?.destroy();
    };
  }, [path]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!doc || !canvas) return;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let cancelled = false;
    void doc
      .getPage(page)
      .then((pdfPage) => {
        if (cancelled) return;
        const width = canvas.parentElement?.clientWidth || 600;
        const base = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({
          scale: (width / base.width) * (window.devicePixelRatio || 1),
        });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        task = pdfPage.render({ canvas, viewport });
        return task.promise;
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page]);

  if (failed) {
    return (
      <p role="alert" className="text-xs text-destructive">
        {t('inbox.mail.previewFailed', {
          defaultValue: 'Preview failed. Download the file instead.',
        })}
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-element bg-background">
        <canvas
          ref={canvasRef}
          className="block h-auto w-full"
          role="img"
          aria-label={t('inbox.mail.previewOf', {
            defaultValue: 'Preview of {{name}}, page {{page}}',
            name: filename,
            page,
          })}
        />
      </div>
      {!doc ? (
        <p className="text-xs text-muted-foreground">
          {t('inbox.mail.previewLoading', { defaultValue: 'Loading preview…' })}
        </p>
      ) : (
        doc.numPages > 1 && (
          <div className="flex items-center justify-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              aria-label={t('inbox.mail.previewPrev', { defaultValue: 'Previous page' })}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </Button>
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {t('inbox.mail.previewPage', {
                defaultValue: 'Page {{page}} of {{total}}',
                page,
                total: doc.numPages,
              })}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={page >= doc.numPages}
              onClick={() => setPage((p) => p + 1)}
              aria-label={t('inbox.mail.previewNext', { defaultValue: 'Next page' })}
            >
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Button>
          </div>
        )
      )}
    </div>
  );
}
