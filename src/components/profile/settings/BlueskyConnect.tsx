import { useState } from 'react';
import { Cloud } from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useBlueskyIdentity } from '@/hooks/useBlueskyIdentity';
import {
  connectBluesky,
  disconnectBluesky,
  handleResolvesTo,
  queerGuideHandleFor,
} from '@/lib/atprotoClient';
import { useProfile } from '@/hooks/useProfile';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/hooks/useAuth';
import { profileEditPath } from '@/lib/profileEditing';
import { Trans, useTranslation } from 'react-i18next';

/** Settings → Privacy: link a Bluesky account via atproto OAuth. */
export function BlueskyConnect() {
  const { identity, save, remove, setUseQueerGuideHandle, setPublishActivity } =
    useBlueskyIdentity();
  const { profile } = useProfile();
  const qgHandle = queerGuideHandleFor(profile?.username);
  const [verified, setVerified] = useState<boolean | null>(null);
  const { user } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handle.trim()) return;
    setBusy(true);
    try {
      await connectBluesky(handle, user ? profileEditPath(user.id, 'privacy') : '/hub');
    } catch (err) {
      setBusy(false);
      toast({
        title: t('settings.bluesky.connectFailed.title', {
          defaultValue: 'Could not reach Bluesky',
        }),
        description:
          err instanceof Error
            ? err.message
            : t('settings.bluesky.connectFailed.description', {
                defaultValue: 'Check the handle and try again.',
              }),
        variant: 'destructive',
      });
    }
  };

  const disconnect = async () => {
    if (!identity) return;
    await disconnectBluesky(identity.did);
    remove.mutate();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle icon={Cloud}>Bluesky</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t('settings.bluesky.description', {
            defaultValue:
              'Connect your Bluesky account to post there from Queer Guide. Nothing is shared until you choose it for a post. Queer Guide never sees your Bluesky password.',
          })}
        </p>
      </CardHeader>
      <CardContent>
        {identity ? (
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm">
              <Trans
                i18nKey="settings.bluesky.connectedAs"
                defaults="Connected as <bold>@{{handle}}</bold>"
                values={{ handle: identity.handle }}
                components={{ bold: <span className="font-bold" /> }}
              />
            </p>
            <Button
              variant="outline"
              onClick={disconnect}
              disabled={remove.isPending || save.isPending}
            >
              {t('settings.bluesky.disconnect', { defaultValue: 'Disconnect' })}
            </Button>
          </div>
        ) : null}
        {identity && (
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-border pt-4">
            <div>
              <Label htmlFor="publish-activity">
                {t('settings.bluesky.publishActivity.label', {
                  defaultValue: 'Publish my activity to Bluesky',
                })}
              </Label>
              <p className="text-xs text-muted-foreground">
                {t('settings.bluesky.publishActivity.help', {
                  defaultValue:
                    'Your public check-ins, ratings, RSVPs and saves are written to your Bluesky account, where anyone can read them. Never for gated places, cruising venues or saunas, or places where being LGBTQ+ is criminalised. Turning this off stops new records; it does not delete ones already published.',
                })}
              </p>
            </div>
            <Switch
              id="publish-activity"
              checked={!!identity.publish_activity}
              onCheckedChange={(on) => setPublishActivity.mutate(on)}
            />
          </div>
        )}
        {identity && (
          <div className="mt-6 flex flex-col gap-4 border-t border-border pt-4">
            {qgHandle ? (
              <>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <Label htmlFor="use-qg-handle">
                      {t('settings.bluesky.qgHandle.label', {
                        defaultValue: 'Use @{{handle}} on Bluesky',
                        handle: qgHandle,
                      })}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t('settings.bluesky.qgHandle.help', {
                        defaultValue:
                          "Queer Guide answers Bluesky's handle check for this name. Turn it off and the handle stops working at once.",
                      })}
                    </p>
                  </div>
                  <Switch
                    id="use-qg-handle"
                    checked={!!identity.use_queer_guide_handle}
                    onCheckedChange={(on) => {
                      setVerified(null);
                      setUseQueerGuideHandle.mutate(on);
                    }}
                  />
                </div>
                {identity.use_queer_guide_handle && (
                  <div className="flex flex-col gap-2 text-sm">
                    <p>
                      <Trans
                        i18nKey="settings.bluesky.qgHandle.steps"
                        defaults="In Bluesky, open Settings → Account → Handle → “I have my own domain”, choose “No DNS panel” and enter <bold>{{handle}}</bold>."
                        values={{ handle: qgHandle }}
                        components={{ bold: <span className="font-bold" /> }}
                      />
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () =>
                          setVerified(await handleResolvesTo(qgHandle, identity.did))
                        }
                      >
                        {t('settings.bluesky.qgHandle.check', { defaultValue: 'Check' })}
                      </Button>
                      {verified !== null && (
                        <span role="status" className="text-xs">
                          {verified
                            ? t('settings.bluesky.qgHandle.verified', {
                                defaultValue: 'Bluesky resolves @{{handle}} to your account.',
                                handle: qgHandle,
                              })
                            : t('settings.bluesky.qgHandle.notActive', {
                                defaultValue:
                                  'Not active yet. Finish the step in Bluesky, then check again.',
                              })}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t('settings.bluesky.qgHandle.unavailable', {
                  defaultValue:
                    'A queer.guide Bluesky handle needs a username made only of letters and numbers.',
                })}
              </p>
            )}
          </div>
        )}
        {identity ? null : (
          <form className="flex flex-col gap-2" onSubmit={connect}>
            <Label htmlFor="bluesky-handle">
              {t('settings.bluesky.handle.label', { defaultValue: 'Bluesky handle' })}
            </Label>
            <div className="flex gap-2">
              <Input
                id="bluesky-handle"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="name.bsky.social"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
              <Button type="submit" disabled={busy || !handle.trim()}>
                {busy
                  ? t('settings.bluesky.handle.opening', { defaultValue: 'Opening Bluesky…' })
                  : t('settings.bluesky.handle.connect', { defaultValue: 'Connect' })}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
