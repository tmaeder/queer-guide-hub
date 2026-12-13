import { describe, expect, it } from 'vitest';
import {
  STAGES,
  STAGE_EDGES,
  automationHealth,
  classifyDomain,
  classifyStage,
  summarizeStages,
  type ProcessAutomation,
} from '../processMapModel';

const a = (
  slug: string,
  target: string | null,
  extra: Partial<ProcessAutomation> = {},
): ProcessAutomation => ({
  slug,
  name: slug,
  description: null,
  enabled: true,
  schedule: '*/5 * * * *',
  last_run_at: null,
  last_run_status: null,
  consecutive_failures: 0,
  lifecycle_state: null,
  action_type: 'cron',
  trigger_type: 'schedule',
  uses_job: true,
  target,
  ...extra,
});

describe('classifyStage', () => {
  it.each([
    ['ev_fill_ticketmaster', 'source-ticketmaster', 'source'],
    ['news_fill_rss', 'source-rss-news', 'source'],
    ['ev_drain_normalize', 'pipeline-normalize', 'normalize'],
    ['vn_drain_validate', 'pipeline-validate', 'validate'],
    ['mp_drain_dedup', 'pipeline-deduplicate', 'dedup'],
    ['mp_drain_quality', 'pipeline-quality-score', 'enrich'],
    ['city_agentic_enrich', 'city-agentic-enrich', 'enrich'],
    ['vn_drain_review', 'pipeline-review-gate', 'review'],
    ['news_drain_commit', null, 'commit'],
    ['dedup_truth_sweep', 'run_dedup_truth_sweep_all', 'dedup_sweep'],
    ['search_reindex_drain', 'search_reindex_drain', 'search'],
    ['event_trust_recompute', 'run_event_trust_recompute', 'quality'],
    ['marketplace_image_mirror', 'marketplace-image-mirror', 'media'],
    ['email_outbox_dispatch', 'run_email_outbox_dispatch', 'comms'],
    ['workflow_runs_purge', 'workflow_runs', 'maintenance'],
    ['workflow_dispatcher_1min', 'workflow-dispatcher', 'orchestration'],
    ['event_city_link', null, 'linking'],
  ])('%s -> %s', (slug, target, stage) => {
    expect(classifyStage({ slug, target, action_type: 'cron' })).toBe(stage);
  });
});

describe('classifyDomain', () => {
  it.each([
    ['news_fill_rss', 'source-rss-news', 'news'],
    ['ev_fill_qcal', 'source-qcal', 'events'],
    ['vn_fill_osm', 'source-osm-venue', 'venues'],
    ['mp_fill_awin', 'source-awin', 'marketplace'],
    ['city_trust_recompute', null, 'places'],
    ['personality_refresh', 'personality-refresh', 'people'],
    ['tag_prose_pass', 'tag-enrichment-sweep', 'tags'],
    ['push_dm', 'push-dispatcher', 'community'],
    ['automation_cron_sync', null, 'system'],
  ])('%s -> %s', (slug, target, domain) => {
    expect(classifyDomain({ slug, target })).toBe(domain);
  });
});

describe('graph', () => {
  it('every edge connects two defined stages', () => {
    const ids = new Set(STAGES.map((s) => s.id));
    for (const e of STAGE_EDGES) {
      expect(ids.has(e.source)).toBe(true);
      expect(ids.has(e.target)).toBe(true);
    }
  });
});

describe('summarizeStages', () => {
  it('counts failing and off, filters by domain, puts failing first', () => {
    const now = Date.parse('2026-12-13T12:00:00Z');
    const list = [
      a('news_drain_validate', 'pipeline-validate', {
        last_run_at: '2026-12-13T11:55:00Z',
        last_run_status: 'success',
      }),
      a('ev_drain_validate', 'pipeline-validate', {
        last_run_status: 'error',
        consecutive_failures: 2,
      }),
      a('vn_drain_validate', 'pipeline-validate', { enabled: false }),
    ];
    const all = summarizeStages(list, null, now).validate;
    expect(all).toMatchObject({ active: 2, failing: 1, off: 1, recentlyActive: true });
    expect(all.automations[0].slug).toBe('ev_drain_validate');

    const news = summarizeStages(list, 'news', now).validate;
    expect(news.automations.map((x) => x.slug)).toEqual(['news_drain_validate']);
  });
});

describe('automationHealth', () => {
  it('treats an auto-paused row as failing', () => {
    expect(automationHealth(a('x', null, { enabled: false, last_run_status: 'auto_paused' }))).toBe(
      'failing',
    );
  });
  it('treats a retired row as off even if it last auto-paused', () => {
    expect(
      automationHealth(
        a('x', null, {
          enabled: false,
          last_run_status: 'auto_paused',
          lifecycle_state: 'retired',
        }),
      ),
    ).toBe('off');
  });
});
