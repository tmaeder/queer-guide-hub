import { useToast } from '@/hooks/use-toast';
import { useFlyerScan, type BuiltSubmission } from '@/hooks/useFlyerScan';
import { FlyerScanUpload } from '@/components/submission/FlyerScanUpload';
import { FlyerScanResults } from '@/components/submission/FlyerScanResults';

/**
 * "Scan a flyer or link" — upload a photo/PDF or paste a URL, review what was
 * extracted, submit the lot in one batch.
 *
 * Like `AddBranch`, this RENDERS the existing machinery rather than
 * reimplementing it: `useFlyerScan` owns the scan/extract/match lifecycle and
 * `FlyerScanUpload` / `FlyerScanResults` own the dropzone and the per-item
 * review table. Lifted verbatim out of `SubmitHub`, where this was the
 * scan-first hero.
 *
 * WHY THIS BRANCH NEEDS THE ROOM. `FlyerScanResults` renders one row per
 * detected item — up to 60 — each with a checkbox, a type select, inline
 * editing, tag chips and a dedup link-or-skip control. That does not fit a
 * 480px dialog, which is why the dialog widens for this branch specifically
 * rather than the whole surface being sized for its largest screen.
 *
 * It is also the heaviest import in the surface (`FlyerScanResults` plus
 * `html-to-image` transitively), which is the other half of why
 * `ContributeSurface` loads every branch lazily.
 */
export function ScanBranch({ onCancel }: { onCancel: () => void }) {
  const flyerScan = useFlyerScan();
  const { toast } = useToast();

  const handleSubmitBatch = async (rows: BuiltSubmission[]) => {
    try {
      const { inserted, enriched } = await flyerScan.submitBatch(rows);
      const linkedNote = enriched > 0 ? ` (${enriched} linked to an existing entry)` : '';
      toast({
        title: `${inserted} item${inserted === 1 ? '' : 's'} submitted${linkedNote}`,
        description: 'Thank you — submissions are reviewed before publishing.',
      });
      flyerScan.reset();
    } catch (err) {
      toast({
        title: 'Submission failed',
        description: err instanceof Error ? err.message : 'Please try again.',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Drop a flyer, photo or PDF — or paste a link (event page, Instagram, venue site, news). We
        extract the details and you review them before anything is submitted.
      </p>

      <FlyerScanUpload
        scanState={flyerScan.scanState}
        error={flyerScan.error}
        currentFileIndex={flyerScan.currentFileIndex}
        totalFiles={flyerScan.totalFiles}
        onFilesSelected={flyerScan.startScan}
        onUrlSubmit={flyerScan.startUrlScan}
        onReset={flyerScan.reset}
      >
        {flyerScan.results.length > 0 && (
          <FlyerScanResults
            results={flyerScan.results}
            onSubmitBatch={handleSubmitBatch}
            onDismiss={flyerScan.reset}
          />
        )}
      </FlyerScanUpload>

      <button
        type="button"
        onClick={onCancel}
        className="self-end text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
      >
        Cancel
      </button>
    </div>
  );
}
