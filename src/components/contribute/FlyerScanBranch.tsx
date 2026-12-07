import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, LockKeyhole } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useFlyerScan, type BuiltSubmission } from '@/hooks/useFlyerScan';
import { FlyerScanUpload } from '@/components/submission/FlyerScanUpload';
import { FlyerScanResults } from '@/components/submission/FlyerScanResults';
import { shareParams, takeSharedFiles } from '@/lib/sharedFiles';

export default function FlyerScanBranch({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useLocalizedNavigate();
  const location = useLocation();

  if (!user) {
    return (
      <Card className="overflow-hidden">
        <div className="h-1 bg-track-pink" aria-hidden="true" />
        <CardContent className="pt-6 sm:p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-full border-[3px] border-track-ring bg-background">
            <LockKeyhole size={18} aria-hidden="true" />
          </div>
          <p className="mt-6 text-title font-bold">
            {t('contribute.auth.title', 'Sign in to contribute')}
          </p>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            {t(
              'contribute.auth.scanBody',
              'An account is required before you can scan and submit items.',
            )}
          </p>
          <div className="mt-8 flex gap-4 max-sm:flex-col-reverse">
            <Button variant="outline" onClick={onBack} className="max-sm:w-full">
              <ArrowLeft size={16} />
              {t('contribute.common.back', 'Back')}
            </Button>
            <Button
              onClick={() =>
                navigate(
                  `/auth?redirect=${encodeURIComponent(`/submit/scan${shareParams(location.search)}`)}`,
                )
              }
              className="max-sm:w-full"
            >
              {t('contribute.auth.cta', 'Sign in or create an account')}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return <AuthenticatedFlyerScan onBack={onBack} />;
}

function AuthenticatedFlyerScan({ onBack }: { onBack: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const flyerScan = useFlyerScan();
  const location = useLocation();
  const navigate = useLocalizedNavigate();
  const handedOff = useRef(false);

  // Something was shared into the app: start scanning it straight away, and
  // drop the params so a reload does not scan it twice.
  const { startScan, startUrlScan } = flyerScan;
  useEffect(() => {
    if (handedOff.current || !location.pathname.endsWith('/submit/scan')) return;
    const params = new URLSearchParams(location.search);
    const sharedUrl = params.get('url');
    const sharedFiles = params.get('shared') === 'files';
    if (!sharedUrl && !sharedFiles) return;
    handedOff.current = true;
    navigate('/submit/scan', { replace: true });
    if (sharedUrl) void startUrlScan(sharedUrl);
    else
      void takeSharedFiles().then((files) => {
        if (files.length > 0) void startScan(files);
      });
  }, [location.pathname, location.search, navigate, startScan, startUrlScan]);

  const submitBatch = async (rows: BuiltSubmission[]) => {
    try {
      const { inserted, enriched } = await flyerScan.submitBatch(rows);
      toast({
        title: t('contribute.scan.submitted', {
          count: inserted,
          defaultValue: '{{count}} item submitted',
        }),
        description:
          enriched > 0
            ? t('contribute.scan.linked', {
                count: enriched,
                defaultValue: '{{count}} linked to an existing entry',
              })
            : t('contribute.scan.reviewNote', 'Submissions are reviewed before publishing.'),
      });
      flyerScan.reset();
    } catch (error) {
      toast({
        title: t('contribute.common.failed', 'Submission failed'),
        description:
          error instanceof Error
            ? error.message
            : t('contribute.common.tryAgain', 'Please try again.'),
        variant: 'destructive',
      });
    }
  };

  return (
    <div>
      <Button variant="ghost" size="sm" onClick={onBack} className="mb-4 -ml-4">
        <ArrowLeft size={16} />
        {t('contribute.common.back', 'Back')}
      </Button>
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
            onSubmitBatch={submitBatch}
            onDismiss={flyerScan.reset}
          />
        )}
      </FlyerScanUpload>
    </div>
  );
}
