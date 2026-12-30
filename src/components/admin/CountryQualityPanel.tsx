import { AlertTriangle, ShieldCheck } from '@/components/icons';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminStat } from '@/components/admin/primitives/AdminStat';
import { useCountryQualityHealth } from '@/hooks/useCountryQualityHealth';

export function CountryQualityPanel() {
  const { data, error, isLoading, isFetching, refetch } = useCountryQualityHealth();

  if (isLoading) {
    return (
      <Card aria-busy="true">
        <CardContent className="py-6 text-13 text-muted-foreground">
          Running the country quality probe…
        </CardContent>
      </Card>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 py-6">
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-bold text-destructive">
              <AlertTriangle size={16} aria-hidden /> Country quality probe did not run
            </p>
            <p className="mt-1 max-w-prose text-13 text-muted-foreground">
              {error instanceof Error ? error.message : 'No health result was returned.'} Missing
              data is never displayed as a clean result.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
            loading={isFetching}
          >
            Retry probe
          </Button>
        </CardContent>
      </Card>
    );
  }

  const issues = Object.entries(data.issues)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-title">
          <ShieldCheck size={16} aria-hidden /> Country quality
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-wrap gap-2">
          <AdminStat label="Countries" value={data.totals.countries} />
          <AdminStat label="Indexable" value={data.totals.indexable} />
          <AdminStat label="Publication ready" value={data.totals.publication_ready} />
          <AdminStat
            label="Critical blockers"
            value={data.totals.blocked}
            hardFail={data.totals.blocked > 0}
          />
        </div>

        <section aria-labelledby="country-quality-dimensions">
          <h3 id="country-quality-dimensions" className="mb-2 text-13 text-muted-foreground">
            Dimension averages · 0–100
          </h3>
          <div className="flex flex-wrap gap-2">
            {Object.entries(data.dimensions).map(([dimension, score]) => (
              <Badge key={dimension} variant="outline" className="font-normal tabular-nums">
                {humanize(dimension)} · {score == null ? 'unavailable' : Math.round(score)}
              </Badge>
            ))}
          </div>
        </section>

        <section aria-labelledby="country-quality-issues">
          <h3 id="country-quality-issues" className="mb-2 text-13 text-muted-foreground">
            Active issue cohorts
          </h3>
          {issues.length ? (
            <div className="flex flex-wrap gap-2">
              {issues.map(([code, count]) => (
                <Badge key={code} variant="outline" className="font-normal">
                  {humanize(code)} · <span className="tabular-nums">{count}</span>
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-13 text-muted-foreground">Probe completed with zero findings.</p>
          )}
        </section>

        <section aria-labelledby="country-quality-backlogs">
          <h3 id="country-quality-backlogs" className="mb-2 text-13 text-muted-foreground">
            Human-review backlogs
          </h3>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-13 text-muted-foreground">
            <Link to="/admin/places-editorial" className="underline underline-offset-4">
              {data.backlogs.editorial_review} editorial drafts
            </Link>
            <Link to="/admin/search-intelligence" className="underline underline-offset-4">
              {data.backlogs.translation_review} translations · {data.backlogs.image_review} images
            </Link>
            <Link to="/admin/geography" className="underline underline-offset-4">
              {data.backlogs.region_review} regions · {data.backlogs.unresolved_geography}{' '}
              unresolved locations
            </Link>
            <span>{data.backlogs.category_other} child records still in “other”</span>
          </div>
        </section>

        <section aria-labelledby="country-review-readiness">
          <h3 id="country-review-readiness" className="mb-2 text-13 text-muted-foreground">
            Review readiness
          </h3>
          {data.review_readiness ? (
            <div className="divide-y divide-border border-y border-border">
              <ReadinessRow
                label="Editorial"
                to="/admin/places-editorial"
                readiness={data.review_readiness.editorial}
              />
              <ReadinessRow
                label="Translations"
                to="/admin/search-intelligence"
                readiness={data.review_readiness.translation}
              />
              <ReadinessRow
                label="Images"
                to="/admin/search-intelligence"
                readiness={data.review_readiness.image}
              />
            </div>
          ) : (
            <p className="text-13 text-muted-foreground">
              Readiness unavailable. Queue totals remain visible, but no proposal should be treated
              as preflighted.
            </p>
          )}
        </section>

        {data.samples.length > 0 && (
          <section aria-labelledby="country-quality-samples">
            <h3 id="country-quality-samples" className="mb-2 text-13 text-muted-foreground">
              Highest-priority countries
            </h3>
            <div className="divide-y divide-border border-y border-border">
              {data.samples.slice(0, 8).map((sample) => (
                <div
                  key={sample.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-13"
                >
                  <span className="font-medium">{sample.name}</span>
                  <span className="text-muted-foreground">
                    {sample.blockers.length} blockers · {sample.warnings.length} warnings
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </CardContent>
    </Card>
  );
}

function ReadinessRow({
  label,
  to,
  readiness,
}: {
  label: string;
  to: string;
  readiness: { total: number; ready: number; blocked: number; issues: Record<string, number> };
}) {
  const activeIssues = Object.entries(readiness.issues)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 py-2 text-13">
      <div className="min-w-0">
        <Link to={to} className="font-medium underline underline-offset-4">
          {label}
        </Link>
        {activeIssues.length > 0 && (
          <p className="mt-0.5 text-muted-foreground">
            {activeIssues.map(([issue, count]) => `${humanize(issue)} · ${count}`).join(' · ')}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 tabular-nums">
        <Badge variant="outline">{readiness.total} total</Badge>
        <Badge variant="outline">{readiness.ready} ready</Badge>
        <Badge variant={readiness.blocked > 0 ? 'destructive' : 'outline'}>
          {readiness.blocked} blocked
        </Badge>
      </div>
    </div>
  );
}

function humanize(value: string): string {
  return value
    .replace(/^COUNTRY_/, '')
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (letter) => letter.toUpperCase());
}
