import { ShieldCheck } from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { AdminStat } from '@/components/admin/primitives/AdminStat';
import { useMilestoneQualitySummary } from '@/hooks/useMilestoneQualitySummary';

export function MilestoneQualityPanel() {
  const { data } = useMilestoneQualitySummary();
  if (!data) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-title">
          <ShieldCheck size={16} aria-hidden />
          Milestone quality
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <AdminStat label="Published" value={data.totals.published} />
          <AdminStat label="Needs attention" value={data.totals.needs_attention} />
          <AdminStat label="Other category" value={data.totals.other} />
          <AdminStat label="Open gaps" value={data.backlog.coverage_open} />
          <AdminStat label="Category reviews" value={data.backlog.category_open} />
          <AdminStat label="Link reviews" value={data.backlog.links_pending} />
          <AdminStat
            label="Duplicate candidates"
            value={data.backlog.duplicates_pending}
            hardFail={data.backlog.duplicates_pending > 0}
          />
          <AdminStat
            label="Confirmed duplicates"
            value={data.backlog.duplicates_confirmed}
            hardFail={data.backlog.duplicates_confirmed > 0}
          />
          <AdminStat label="Average completeness" value={data.averages.completeness} />
          <AdminStat label="Average trust" value={data.averages.trust} />
          <AdminStat label="Tier A image/waiver" value={`${data.coverage.tier_a_media}%`} />
          <AdminStat
            label="Tier B imagery"
            value={`${data.coverage.tier_b_imagery}%`}
            hardFail={data.coverage.tier_b_imagery < 70}
          />
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Quality coverage by tier">
          {(['A', 'B', 'C'] as const).map((tier) => {
            const item = data.tiers[tier];
            const pct = item.total ? Math.round((100 * item.ready) / item.total) : 100;
            return (
              <Badge key={tier} variant="outline" className="font-normal">
                Tier {tier}: {item.ready}/{item.total} ready ({pct}%)
              </Badge>
            );
          })}
          <Badge variant="secondary" className="font-normal">
            Category acceptance {data.acceptance.category}% · link acceptance{' '}
            {data.acceptance.links}%
          </Badge>
        </div>
        {data.backlog.oldest && (
          <p className="m-0 text-13 text-muted-foreground">
            Oldest open remediation item: {new Date(data.backlog.oldest).toLocaleDateString()}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
