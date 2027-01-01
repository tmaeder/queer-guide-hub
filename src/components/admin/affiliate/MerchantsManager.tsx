import { ContentListPanel } from '@/components/cms/ContentListPanel';
import { merchantListConfig } from '@/components/admin/business/organisationListConfigs';
/**
 * Merchants manager — every marketplace vendor with its sync state, listing
 * stats, link health, clicks/commission and affiliate configuration in one
 * table (admin_merchant_overview RPC). Writes go through the vendor-hub
 * RPC path (useMarketplaceMerchants — admin_upsert/delete RPCs, the table
 * itself stays write-locked); "Sync now" targets one merchant by id.
 *
 * Single implementation for both mount points (the former vendors/ variant
 * was folded in here): unscoped inside the Business console's Merchants tab,
 * and `organizationId`-scoped on a business detail page, where it lists only
 * that org's merchants and pre-links new ones to it.
 */

import { useMemo, useState } from 'react';
import { useMerchantOverview } from './useMerchantOverview';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { untypedSupabase } from '@/integrations/supabase/untyped';
import { useAffiliateLinks } from '@/hooks/useAffiliateLinks';
import { useMarketplaceMerchants, useOrganizationOptions } from '@/hooks/useMarketplaceMerchants';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MerchantDrawer } from './MerchantDrawer';
import type { MerchantOverviewRow } from './merchantTypes';
import { StructuredValueEditor } from '@/components/cms/fields/structured/StructuredValueEditor';

// Whitelist enforced by admin_upsert_marketplace_merchant.
const PROVIDERS = ['shopify-public', 'woocommerce-public', 'etsy', 'crawl'];
const NO_PARTNER = 'none';
const NO_ORG = 'none';

const emptyForm = {
  provider: 'shopify-public',
  slug: '',
  display_name: '',
  shop_domain: '',
  api_key_env: '',
  awin_advertiser_id: '',
  affiliate_partner_id: NO_PARTNER,
  organization_id: NO_ORG,
  config: {} as Record<string, unknown>,
  is_enabled: true,
};

export function MerchantsManager({
  days = '30',
  organizationId,
}: {
  days?: string;
  /** Scope to one business: filters the table and pre-links new merchants. */
  organizationId?: string;
}) {
  const queryClient = useQueryClient();
  const { partners } = useAffiliateLinks();
  const {
    data: merchantRows,
    isLoading: registryLoading,
    error: registryError,
    upsert,
    remove,
    sync,
  } = useMarketplaceMerchants();
  const { data: orgOptions } = useOrganizationOptions();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [drawerMerchant, setDrawerMerchant] = useState<MerchantOverviewRow | null>(null);

  const { data: rows, isLoading, isFetching, error } = useMerchantOverview(days);
  // A retained query result is not fresh evidence after a failed/in-flight refresh.
  const statisticsReady = Boolean(rows && !isFetching && !error);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['merchant-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['admin-merchants'] });
  };

  // admin_merchant_overview is stats-only and carries no organization_id, so
  // the org link comes from the merchants table rows we already load.
  const orgByMerchant = useMemo(
    () => new Map((merchantRows ?? []).map((m) => [m.id, m.organization_id ?? null])),
    [merchantRows],
  );

  const openCreate = () => {
    setEditId(null);
    setForm({ ...emptyForm, organization_id: organizationId ?? NO_ORG });
    setDialogOpen(true);
  };

  const openEdit = (m: MerchantOverviewRow) => {
    setEditId(m.merchant_id);
    void untypedSupabase
      .from('marketplace_merchants')
      .select('api_key_env, config')
      .eq('id', m.merchant_id)
      .single()
      .then(({ data }: { data: { api_key_env: string | null; config: unknown } | null }) => {
        setForm({
          provider: m.provider,
          slug: m.slug,
          display_name: m.display_name,
          shop_domain: m.shop_domain ?? '',
          api_key_env: data?.api_key_env ?? '',
          awin_advertiser_id: m.awin_advertiser_id ?? '',
          affiliate_partner_id: m.affiliate_partner_id ?? NO_PARTNER,
          organization_id: orgByMerchant.get(m.merchant_id) ?? NO_ORG,
          config:
            data?.config && typeof data.config === 'object' && !Array.isArray(data.config)
              ? (data.config as Record<string, unknown>)
              : {},
          is_enabled: m.is_enabled,
        });
        setDialogOpen(true);
      });
  };

  const handleSave = async () => {
    if (!form.slug.trim() || !form.display_name.trim()) {
      toast.error('Slug and display name are required');
      return;
    }
    const config = form.config;
    setSaving(true);
    try {
      await upsert.mutateAsync({
        ...(editId ? { id: editId } : { provider: form.provider, slug: form.slug.trim() }),
        display_name: form.display_name.trim(),
        shop_domain: form.shop_domain.trim() || null,
        api_key_env: form.api_key_env.trim() || null,
        awin_advertiser_id: form.awin_advertiser_id.trim() || null,
        affiliate_partner_id:
          form.affiliate_partner_id === NO_PARTNER ? null : form.affiliate_partner_id,
        organization_id: form.organization_id === NO_ORG ? null : form.organization_id,
        config,
        is_enabled: form.is_enabled,
      });
      toast.success(editId ? 'Merchant updated' : 'Merchant created');
      setDialogOpen(false);
      invalidate();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (m: MerchantOverviewRow, enabled: boolean) => {
    try {
      await upsert.mutateAsync({ id: m.merchant_id, is_enabled: enabled });
      invalidate();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Update failed');
    }
  };

  const handleDelete = async (m: MerchantOverviewRow) => {
    if (m.listings_total > 0) {
      toast.error('Merchant has listings — disable it instead of deleting.');
      return;
    }
    if (!confirm(`Delete merchant "${m.display_name}"?`)) return;
    try {
      await remove.mutateAsync(m.merchant_id);
      toast.success('Merchant deleted');
      invalidate();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  };

  const handleSync = async (m: MerchantOverviewRow) => {
    setSyncing(m.merchant_id);
    try {
      const result = await sync.mutateAsync({ id: m.merchant_id });
      if (result.status === 'ok')
        toast.success(`Synced ${m.display_name}: ${result.items ?? 0} items`);
      else if (result.status === 'skipped') toast.info(`${m.display_name}: no public feed to sync`);
      else toast.error(`Sync failed: ${result.error ?? 'unknown'}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Sync failed');
    } finally {
      setSyncing(null);
      invalidate();
    }
  };

  const registryRows = useMemo(
    () =>
      (merchantRows ?? [])
        .filter((m) => !organizationId || m.organization_id === organizationId)
        .map((m) => ({
          id: m.id,
          slug: m.slug,
          display_name: m.display_name,
          shop_domain: m.shop_domain,
          provider: m.provider,
          partner_name: m.affiliate_partners?.partner_name,
          last_sync_status: m.last_sync_status,
          last_sync_at: m.last_sync_at,
          updated_at: m.last_sync_at,
          is_enabled: m.is_enabled,
          status: m.is_enabled ? 'active' : 'disabled',
        })),
    [merchantRows, organizationId],
  );
  const listRows = useMemo(
    () =>
      (rows ?? [])
        .filter((m) => !organizationId || orgByMerchant.get(m.merchant_id) === organizationId)
        .map((m) => ({
          ...m,
          id: m.merchant_id,
          listings_active: Number(m.listings_active),
          link_broken: Number(m.link_broken),
          link_timeout: Number(m.link_timeout),
          clicks: Number(m.clicks),
          commission_usd: Number(m.commission_usd),
          status: m.is_enabled ? 'active' : 'disabled',
          updated_at: m.last_sync_at,
        })),
    [rows, organizationId, orgByMerchant],
  );
  return (
    <div>
      {!statisticsReady && (
        <div role="status" className="flex items-center gap-2 py-2 text-sm">
          {isLoading || isFetching
            ? 'Loading merchant statistics…'
            : 'Merchant statistics unavailable.'}
          {error && (
            <Button variant="outline" size="sm" onClick={invalidate}>
              Retry statistics
            </Button>
          )}
        </div>
      )}
      <ContentListPanel
        contentTypeId={merchantListConfig.id}
        configOverride={merchantListConfig}
        workspace
        operational
        hideHeader
        source={{
          rows: statisticsReady ? listRows : registryRows,
          loading: (!statisticsReady || Boolean(organizationId)) && registryLoading,
          error:
            (!statisticsReady || organizationId) && registryError ? registryError.message : null,
          refresh: invalidate,
        }}
        onCreate={openCreate}
        onEditRow={
          statisticsReady
            ? (row) => setDrawerMerchant(row as unknown as MerchantOverviewRow)
            : invalidate
        }
        rowActions={(row) => {
          if (!statisticsReady) return [{ label: 'Retry statistics', run: invalidate }];
          const m = row as unknown as MerchantOverviewRow;
          return [
            { label: 'Edit configuration', run: () => openEdit(m) },
            {
              label: m.is_enabled ? 'Disable' : 'Enable',
              run: () => handleToggle(m, !m.is_enabled),
            },
            { label: 'Sync now', run: () => handleSync(m), disabled: syncing === m.merchant_id },
            { label: 'Delete…', run: () => handleDelete(m), destructive: true },
          ];
        }}
      />
      <MerchantDrawer
        merchant={drawerMerchant}
        days={days}
        onClose={() => setDrawerMerchant(null)}
      />
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editId ? 'Edit merchant' : 'New merchant'}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 mt-2">
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="m-provider">Provider</Label>
                <Select
                  value={form.provider}
                  onValueChange={(v) => setForm((f) => ({ ...f, provider: v }))}
                  disabled={!!editId}
                >
                  <SelectTrigger id="m-provider">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROVIDERS.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="m-slug">Slug *</Label>
                <Input
                  id="m-slug"
                  value={form.slug}
                  disabled={!!editId}
                  onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
                  placeholder="ohmyfantasy"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="m-name">Display name *</Label>
              <Input
                id="m-name"
                value={form.display_name}
                onChange={(e) => setForm((f) => ({ ...f, display_name: e.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="m-domain">Shop domain</Label>
              <Input
                id="m-domain"
                value={form.shop_domain}
                onChange={(e) => setForm((f) => ({ ...f, shop_domain: e.target.value }))}
                placeholder="shop.example.com"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="m-awin">Awin advertiser ID</Label>
                <Input
                  id="m-awin"
                  value={form.awin_advertiser_id}
                  onChange={(e) => setForm((f) => ({ ...f, awin_advertiser_id: e.target.value }))}
                  placeholder="12345"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="m-keyenv">API key env name</Label>
                <Input
                  id="m-keyenv"
                  value={form.api_key_env}
                  onChange={(e) => setForm((f) => ({ ...f, api_key_env: e.target.value }))}
                  placeholder="ETSY_API_KEY"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="m-partner">Affiliate partner</Label>
              <Select
                value={form.affiliate_partner_id}
                onValueChange={(v) => setForm((f) => ({ ...f, affiliate_partner_id: v }))}
              >
                <SelectTrigger id="m-partner">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PARTNER}>None</SelectItem>
                  {partners.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.partner_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="m-org">Business</Label>
              <Select
                value={form.organization_id}
                onValueChange={(v) => setForm((f) => ({ ...f, organization_id: v }))}
              >
                <SelectTrigger id="m-org">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_ORG}>Not linked</SelectItem>
                  {(orgOptions ?? []).map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                The organizations-spine row this vendor belongs to. Leave unlinked and the nightly
                backfill will adopt or mint one.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Config</Label>
              <StructuredValueEditor
                value={form.config}
                onChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    config:
                      v && typeof v === 'object' && !Array.isArray(v)
                        ? (v as Record<string, unknown>)
                        : {},
                  }))
                }
                label="Config"
              />
              <p className="text-xs text-muted-foreground">
                Passed to the source function. Secrets stay in env — reference the env var name
                above, never a key.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="m-enabled"
                checked={form.is_enabled}
                onCheckedChange={(v) => setForm((f) => ({ ...f, is_enabled: v }))}
              />
              <Label htmlFor="m-enabled">Enabled</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
