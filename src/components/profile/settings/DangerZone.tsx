import { useState } from 'react';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { Database, Download, Package, Trash2, UserX } from '@/components/icons';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
} from '@/components/ui/alert-dialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { Trans, useTranslation } from 'react-i18next';

interface DangerZoneProps {
  /** The user's username, re-typed to confirm deletion. Falls back to email. */
  username?: string | null;
}

/**
 * GDPR Art. 20 (export) + Art. 17 (erasure) self-service controls.
 * Calls the `export-my-data` and `delete-account` edge functions (both
 * self-scoped via the caller's JWT).
 */
export function DangerZone({ username }: DangerZoneProps) {
  const { user, signOut } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();

  const [exporting, setExporting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Re-typed value must match username, or email if no username is set.
  const expected = (username ?? user?.email ?? '').trim();
  const yourUsername = t('settings.dangerZone.dialog.yourUsername', {
    defaultValue: 'your username',
  });
  const canDelete =
    expected.length > 0 && confirmText.trim().toLowerCase() === expected.toLowerCase();

  const handleExport = async () => {
    setExporting(true);
    try {
      const { data, error } = await supabase.functions.invoke('export-my-data');
      if (error || !data) throw error ?? new Error('No data returned');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `queerguide-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({
        title: t('settings.dangerZone.export.success', {
          defaultValue: 'Your data has been downloaded.',
        }),
      });
    } catch (e) {
      console.error('export failed', e);
      toast({
        title: t('settings.dangerZone.export.failed', {
          defaultValue: "Couldn't prepare your data. Please try again.",
        }),
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    if (!canDelete) return;
    setDeleting(true);
    try {
      const { data, error } = await supabase.functions.invoke('delete-account', {
        body: { confirmation: confirmText.trim() },
      });
      if (error || !data?.success) throw error ?? new Error('Deletion failed');
      toast({
        title: t('settings.dangerZone.delete.success', {
          defaultValue: 'Your account has been deleted.',
        }),
      });
      await signOut();
      window.location.assign('/');
    } catch (e) {
      console.error('delete failed', e);
      toast({
        title: t('settings.dangerZone.delete.failed', {
          defaultValue: "Couldn't delete your account. Please contact support.",
        }),
        variant: 'destructive',
      });
      setDeleting(false);
    }
  };

  return (
    <Card className="border border-destructive/40">
      <CardContent className="pt-6 flex flex-col gap-6">
        <div>
          <p className="flex items-center gap-2.5 font-semibold">
            <Database size={18} aria-hidden className="shrink-0 text-muted-foreground" />
            {t('settings.dangerZone.title', { defaultValue: 'Your data' })}
          </p>
          <p className="text-sm text-muted-foreground">
            {t('settings.dangerZone.description', {
              defaultValue:
                'Download a copy of everything we hold about you, or permanently delete your account.',
            })}
          </p>
        </div>

        {/* Export — Art. 20 portability */}
        <div className="flex flex-col gap-2">
          <p className="flex items-center gap-2.5 text-sm font-medium">
            <Package size={18} aria-hidden className="shrink-0 text-muted-foreground" />
            {t('settings.dangerZone.export.title', { defaultValue: 'Download my data' })}
          </p>
          <p className="text-sm text-muted-foreground">
            {t('settings.dangerZone.export.description', {
              defaultValue:
                'Get a copy of your profile, activity, and saved content as a JSON file.',
            })}
          </p>
          <div>
            <Button variant="outline" onClick={handleExport} disabled={exporting}>
              {exporting ? (
                <TrackLoader size={16} className="mr-2" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {exporting
                ? t('settings.dangerZone.export.preparing', {
                    defaultValue: 'Preparing your data…',
                  })
                : t('settings.dangerZone.export.title', { defaultValue: 'Download my data' })}
            </Button>
          </div>
        </div>

        {/* Delete — Art. 17 erasure */}
        <div className="flex flex-col gap-2 pt-6">
          <p className="flex items-center gap-2.5 text-sm font-medium">
            <UserX size={18} aria-hidden className="shrink-0 text-muted-foreground" />
            {t('settings.dangerZone.delete.title', { defaultValue: 'Delete my account' })}
          </p>
          <p className="text-sm text-muted-foreground">
            {t('settings.dangerZone.delete.description', {
              defaultValue:
                'Permanently delete your account and all personal data. This cannot be undone.',
            })}
          </p>
          <div>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmText('');
                setDialogOpen(true);
              }}
            >
              <Trash2 className="h-4 w-4" />
              {t('settings.dangerZone.delete.title', { defaultValue: 'Delete my account' })}
            </Button>
          </div>
        </div>
      </CardContent>

      <AlertDialog
        open={dialogOpen}
        onOpenChange={(o) => {
          if (!deleting) setDialogOpen(o);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('settings.dangerZone.dialog.title', {
                defaultValue: 'Permanently delete your account?',
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('settings.dangerZone.dialog.description', {
                defaultValue:
                  'This deletes your profile, identity and dating data, messages, trips you own, photos, and all your activity. This is permanent and cannot be undone.',
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="flex flex-col gap-2">
            <Label htmlFor="delete-confirm">
              <Trans
                i18nKey="settings.dangerZone.dialog.confirmLabel"
                defaults="Type <bold>{{value}}</bold> to confirm"
                values={{ value: expected || yourUsername }}
                components={{ bold: <span className="font-semibold" /> }}
              />
            </Label>
            <Input
              id="delete-confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={expected || yourUsername}
              autoComplete="off"
              disabled={deleting}
            />
          </div>

          <AlertDialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={deleting}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={!canDelete || deleting}>
              {deleting ? <TrackLoader size={16} className="mr-2" /> : null}
              {deleting
                ? t('settings.dangerZone.dialog.deleting', {
                    defaultValue: 'Deleting your account…',
                  })
                : t('settings.dangerZone.dialog.confirm', { defaultValue: 'Delete forever' })}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
