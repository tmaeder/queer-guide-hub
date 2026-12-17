import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { lazyRetry } from '@/utils/lazyRetry';
import { supabase } from '@/integrations/supabase/client';
import { AdminEmpty } from '@/components/admin/primitives/AdminEmpty';
import { Check, Mail, RefreshCw } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { EmailMeasurement } from '@/components/admin/email/EmailMeasurement';
import { EmailContent } from '@/components/admin/email/EmailContent';
import { EmailContacts } from '@/components/admin/email/EmailContacts';
import { EmailAudiences } from '@/components/admin/email/EmailAudiences';
import { EmailOperations } from '@/components/admin/email/EmailOperations';
import { EmailJourneys } from '@/components/admin/email/EmailJourneys';
import { EmailCampaigns, type Campaign } from '@/components/admin/email/EmailCampaigns';
const EmailTemplates = lazyRetry(() => import('./EmailTemplates'));
const emailSections = [
  {
    label: 'Build',
    tabs: [
      ['campaigns', 'Campaigns'],
      ['templates', 'Templates'],
      ['content', 'Content'],
    ],
  },
  {
    label: 'Audience',
    tabs: [
      ['subscribers', 'Subscribers'],
      ['audiences', 'Audiences'],
    ],
  },
  {
    label: 'Delivery',
    tabs: [
      ['journeys', 'Journeys'],
      ['delivery', 'Delivery'],
      ['operations', 'Operations'],
      ['measurement', 'Measurement'],
    ],
  },
] as const;
type EmailTab = (typeof emailSections)[number]['tabs'][number][0];
const workspaceTabs: string[] = emailSections.flatMap((section) => section.tabs.map(([id]) => id));

interface Message {
  id: string;
  recipient_email: string;
  provider_id: string | null;
  status: string;
  attempts: number;
  template_key: string | null;
  category?: string;
  last_error: string | null;
  created_at: string;
}
interface Overview {
  configured: boolean;
  capabilities?: { marketing: boolean; marketingProvider?: string; sender?: string };
  campaigns: Campaign[];
  messages: Message[];
  subscribers: number;
  suppressions: number;
  templates: { template_key: string; name: string; is_active: boolean }[];
}
export default function EmailPlatform() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') ?? 'campaigns';
  const subscriber = searchParams.get('subscriber');
  const subscriberId =
    subscriber && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(subscriber)
      ? subscriber
      : undefined;
  const subscribersUrl = new URLSearchParams(searchParams);
  subscribersUrl.delete('subscriber');
  const tab = workspaceTabs.includes(requestedTab) ? requestedTab : 'campaigns';
  const [visited, setVisited] = useState(new Set([tab]));
  if (!visited.has(tab)) setVisited(new Set([...visited, tab]));
  const show = (section: EmailTab) => visited.has(section) && data;

  // Radix can activate a tab on both pointer-down and focus before navigation renders.
  // Deduplicate those events so one tab selection creates one history entry.
  const pendingTab = useRef(tab);
  useEffect(() => {
    pendingTab.current = tab;
  }, [tab]);
  const selectTab = (value: string) => {
    if (pendingTab.current === value) return;
    pendingTab.current = value;
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('tab', value);
      return next;
    });
  };
  const [data, setData] = useState<Overview | null>(null),
    [error, setError] = useState(false);
  const [audienceRevision, setAudienceRevision] = useState(0);
  const [testingProvider, setTestingProvider] = useState(false);
  const [providerTest, setProviderTest] = useState<string | null>(null);
  const marketing = data?.capabilities?.marketing === true;
  const checkProvider = async () => {
    if (testingProvider) return;
    setTestingProvider(true);
    setProviderTest(null);
    try {
      const response = await supabase.functions.invoke('email-admin', {
        body: { action: 'campaign-provider-test' },
      });
      if (response.error || response.data?.verified !== true) {
        const message = await response.error?.context?.json?.().catch(() => null);
        setProviderTest(
          message?.reason
            ? `Simulated delivery failed (${message.reason}).`
            : 'Simulated delivery could not be verified.',
        );
      } else {
        setProviderTest('Resend accepted simulated delivery. No subscriber received email.');
      }
    } catch {
      setProviderTest('Simulated delivery could not be verified.');
    } finally {
      setTestingProvider(false);
    }
  };
  const loadRequest = useRef(0);
  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    setError(false);
    try {
      const response = await supabase.functions.invoke('email-admin', { method: 'GET' });
      if (request !== loadRequest.current) return;
      if (
        response.error ||
        !Array.isArray(response.data?.campaigns) ||
        !Array.isArray(response.data?.templates)
      )
        throw new Error('overview');
      setData(response.data);
    } catch {
      if (request === loadRequest.current) setError(true);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Fetch remote preferences/workspace data on mount.
    void load();
  }, [load]);
  return (
    <div className="space-y-6">
      <AdminArchetypeHeader
        title="Email campaigns"
        actions={
          tab !== 'templates' ? (
            <Button variant="ghost" size="sm" onClick={() => void load()}>
              <RefreshCw className="size-4" aria-hidden /> Refresh
            </Button>
          ) : undefined
        }
      />
      <Tabs value={tab} onValueChange={selectTab}>
        <TabsList
          aria-label="Email workspace"
          className="flex h-auto w-full min-w-0 justify-start overflow-x-auto rounded-container border border-border-hairline bg-muted/40 p-2"
        >
          {emailSections.map((section) => (
            <div
              role="group"
              key={section.label}
              aria-label={section.label}
              className="shrink-0 border-r border-border-hairline px-2 last:border-r-0"
            >
              <p aria-hidden="true" className="px-2 text-xs font-medium text-muted-foreground">
                {section.label}
              </p>
              <div className="mt-2 flex gap-1">
                {section.tabs.map(([id, label]) => (
                  <TabsTrigger key={id} value={id}>
                    {label}
                  </TabsTrigger>
                ))}
              </div>
            </div>
          ))}
        </TabsList>
        <TabsContent value="templates" forceMount className="data-[state=inactive]:hidden">
          {visited.has('templates') && (
            <Suspense fallback={<p role="status">Loading templates…</p>}>
              <EmailTemplates embedded onSaved={load} />
            </Suspense>
          )}
        </TabsContent>
        <div hidden={tab === 'templates'} className="space-y-4 pt-4">
          {tab === 'campaigns' && data && (
            <div className="flex flex-wrap items-center gap-2 text-13">
              <Badge variant={marketing ? 'secondary' : 'outline'}>
                {marketing ? (
                  <Check className="size-3.5" aria-hidden />
                ) : (
                  <Mail className="size-3.5" aria-hidden />
                )}
                {marketing
                  ? `Sending via ${data.capabilities?.marketingProvider ?? 'Resend'}`
                  : 'Campaign delivery unavailable'}
              </Badge>
              <span className="text-muted-foreground">
                {data.subscribers} confirmed subscribers
              </span>
            </div>
          )}
          {error && (
            <div role="alert" className="flex flex-wrap items-center gap-2">
              <p>Email administration could not load.</p>
              <Button variant="outline" onClick={() => void load()}>
                Retry
              </Button>
            </div>
          )}
          {!data && !error && <p role="status">Loading email workspace…</p>}
        </div>
        <TabsContent
          value="campaigns"
          forceMount
          className="data-[state=inactive]:hidden"
          aria-busy={!data && !error}
        >
          {show('campaigns') && data && (
            <EmailCampaigns
              campaigns={data.campaigns}
              templates={data.templates}
              refresh={load}
              audienceRevision={audienceRevision}
              deliveryEnabled={marketing}
            />
          )}
        </TabsContent>
        <TabsContent
          value="audiences"
          forceMount
          className="data-[state=inactive]:hidden"
          aria-busy={!data && !error}
        >
          {show('audiences') && (
            <EmailAudiences onSaved={() => setAudienceRevision((v) => v + 1)} />
          )}
        </TabsContent>
        <TabsContent
          value="content"
          forceMount
          className="data-[state=inactive]:hidden"
          aria-busy={!data && !error}
        >
          {show('content') && data && <EmailContent templates={data.templates} />}
        </TabsContent>
        <TabsContent
          value="journeys"
          forceMount
          className="data-[state=inactive]:hidden"
          aria-busy={!data && !error}
        >
          {show('journeys') && <EmailJourneys />}
        </TabsContent>
        <TabsContent value="measurement" aria-busy={!data && !error}>
          {show('measurement') && <EmailMeasurement />}
        </TabsContent>
        <TabsContent value="operations" aria-busy={!data && !error}>
          {show('operations') && <EmailOperations />}
        </TabsContent>
        <TabsContent value="delivery" aria-busy={!data && !error}>
          {show('delivery') && data && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 rounded-container border border-border-hairline bg-background p-4">
                <div className="space-y-2">
                  <h2 className="font-semibold">Sending accounts</h2>
                  <p className="text-13 text-muted-foreground">
                    Campaigns ·{' '}
                    {marketing ? `Resend · ${data.capabilities?.sender}` : 'Provider unavailable'}
                  </p>
                  <p className="text-13 text-muted-foreground">
                    Transactional · {data.configured ? 'Cloudflare' : 'Provider unavailable'} ·{' '}
                    {data.suppressions} suppressed addresses
                  </p>
                  {providerTest && (
                    <p role="status" className="text-13">
                      {providerTest}
                    </p>
                  )}
                </div>
                {marketing && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={testingProvider}
                    onClick={() => void checkProvider()}
                  >
                    {testingProvider ? 'Checking provider…' : 'Test campaign provider'}
                  </Button>
                )}
              </div>
              <h2 className="font-semibold">Recent deliveries</h2>
              {!data.messages.length ? (
                <AdminEmpty noun="deliveries" />
              ) : (
                <ul className="divide-y divide-border">
                  {data.messages.map((m) => (
                    <li key={m.id} className="space-y-2 py-4">
                      <div className="flex flex-wrap justify-between gap-2">
                        <strong>
                          {m.template_key || 'Email'}{' '}
                          <span className="text-muted-foreground">
                            · {m.category === 'marketing' ? 'Campaign' : 'Transactional'}
                          </span>
                        </strong>
                        <span>{m.status}</span>
                      </div>
                      <p className="break-all text-sm">{m.recipient_email}</p>
                      <p className="break-all text-sm text-muted-foreground">Message ID: {m.id}</p>
                      <p className="text-sm text-muted-foreground">
                        {new Date(m.created_at).toLocaleString()} · {m.attempts} attempts
                      </p>
                      {m.last_error && <p className="break-words text-sm">{m.last_error}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </TabsContent>
        <TabsContent
          value="subscribers"
          forceMount
          className="data-[state=inactive]:hidden"
          aria-busy={!data && !error}
        >
          {show('subscribers') && (
            <>
              {subscriberId && (
                <Button asChild variant="outline">
                  <Link to={`?${subscribersUrl}`}>All subscribers</Link>
                </Button>
              )}
              <EmailContacts subscriberId={subscriberId} />
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
