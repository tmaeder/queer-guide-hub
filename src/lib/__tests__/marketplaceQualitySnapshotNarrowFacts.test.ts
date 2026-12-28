import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const patch = readFileSync(resolve(process.cwd(), 'supabase/migrations/99991798465800_marketplace_quality_snapshot_narrow_facts.sql'), 'utf8');
// The complete original snapshot aggregate and actual failure-metric function,
// without the later persistent snapshot/alert writes. The patch applies its
// exact production anchors to these functions in an isolated database.
const statsStatement = String.raw`  WITH active_listings AS MATERIALIZED (
    SELECT source_type,department,btrim(coalesce(description,'')) description,images,merchant_id,
      link_checked_at,last_seen_at,attributes_extracted_at,content_rating,subcategory_group,subcategory,tagged_at
    FROM public.marketplace_listings WHERE status='active'
  ), linked_images AS MATERIALIZED (
    SELECT ial.entity_id,ia.id,ia.width,ia.height,ia.optimization_status,ia.alt_text
    FROM public.image_asset_links ial JOIN public.image_assets ia ON ia.id=ial.asset_id
    WHERE ial.entity_type='marketplace_listing'
  ), image_states AS MATERIALIZED (
    SELECT entity_id,bool_or(optimization_status='failed') failed,
      bool_or(optimization_status IN('optimized','cdn_optimized')) optimized,
      bool_or(width IS NULL OR height IS NULL) dimensions_missing,
      bool_or(coalesce(btrim(alt_text),'')='') alt_missing
    FROM linked_images GROUP BY entity_id
  ), boiler AS (
    SELECT md5(lower(description)) h, count(*) n
    FROM active_listings WHERE description<>''
    GROUP BY 1 HAVING count(*)>5
  ), pixel_sample AS (
    SELECT ia.id,ia.width
    FROM linked_images ia JOIN public.marketplace_listings ml ON ml.id=ia.entity_id
    WHERE ml.status='active'
      AND ia.width IS NOT NULL AND ia.width>0
    ORDER BY md5(ia.id::text||date_trunc('month',now())::text)
    LIMIT 500
  ), l AS (
    SELECT count(*) active_total,
      count(*) FILTER(WHERE department='other') dept_other,
      count(*) FILTER(WHERE description='') no_description,
      count(*) FILTER(WHERE length(description) BETWEEN 1 AND 79) thin_description,
      count(*) FILTER(WHERE coalesce(array_length(images,1),0)=0) no_image,
      count(*) FILTER(WHERE merchant_id IS NULL) no_merchant_id,
      count(*) FILTER(WHERE link_checked_at IS NULL) link_never_checked,
      count(*) FILTER(WHERE (link_checked_at IS NULL OR link_checked_at<now()-interval '30 days')
                            AND (last_seen_at IS NULL OR last_seen_at<now()-interval '30 days')) link_stale_30d,
      count(*) FILTER(WHERE attributes_extracted_at IS NULL) attributes_pending,
      count(*) FILTER(WHERE content_rating='sfw' AND (
        subcategory_group IN ('dildos','vibrators','anal_toys','cock_rings','chastity','masturbators','sex_toys')
        OR (subcategory_group='pup_play' AND lower(coalesce(subcategory,'')) ~ 'pup[ _-](hoods?|masks?)')
        OR (subcategory_group='impact_play' AND lower(coalesce(subcategory,'')) ~ 'pain[ _&-]+punishment')
      )) safety_conflicts,
      count(*) FILTER(WHERE tagged_at IS NOT NULL) tagged
    FROM active_listings
  ) SELECT jsonb_build_object(
    'active_total',l.active_total,'dept_other',l.dept_other,'no_description',l.no_description,
    'thin_description',l.thin_description,'boilerplate_rows',coalesce((SELECT sum(n) FROM boiler),0),
    'boilerplate_groups',coalesce((SELECT count(*) FROM boiler),0),'no_image',l.no_image,
    'no_merchant_id',l.no_merchant_id,'source_link_missing',(SELECT count(*) FROM public.marketplace_listings x WHERE x.status='active' AND NOT EXISTS(SELECT 1 FROM public.marketplace_listing_sources s WHERE s.listing_id=x.id)),
    'link_never_checked',l.link_never_checked,'link_stale_30d',l.link_stale_30d,
    'attributes_pending',l.attributes_pending,'variant_rows',(SELECT count(*) FROM public.marketplace_listing_variants),
    'variant_listings',(SELECT count(DISTINCT listing_id) FROM public.marketplace_listing_variants),
    'image_opt_failed',(SELECT count(*) FROM image_states WHERE failed),
    'image_opt_missing',(SELECT count(*) FROM public.marketplace_listings x WHERE x.status='active' AND NOT EXISTS(SELECT 1 FROM image_states ims WHERE ims.entity_id=x.id AND ims.optimized)),
    'image_dimensions_missing',(SELECT count(*) FROM image_states WHERE dimensions_missing),
    'image_pixel_sample_size',(SELECT count(*) FROM pixel_sample),
    'image_under_600px',(SELECT count(*) FROM pixel_sample WHERE width<600),
    'image_under_800px',(SELECT count(*) FROM pixel_sample WHERE width<800),
    'image_under_600px_pct',(SELECT coalesce(round(100.0*count(*) FILTER(WHERE width<600)/nullif(count(*),0),1),0) FROM pixel_sample),
    'alt_text_missing',(SELECT count(*) FROM image_states WHERE alt_missing),
    'safety_conflicts',l.safety_conflicts,'inactive_unexplained',(SELECT count(*) FROM public.marketplace_listings WHERE status='inactive' AND archived_reason IS NULL),
    'price_history_usd_missing',(SELECT count(*) FROM public.marketplace_price_history WHERE price_usd IS NULL),
    'variant_worker_enabled',coalesce((SELECT enabled::int FROM public.admin_automations WHERE slug='marketplace_variant_backfill'),0),
    'variant_worker_failures',coalesce((SELECT consecutive_failures FROM public.admin_automations WHERE slug='marketplace_variant_backfill'),0),
    'variant_last_productive_hours',coalesce((SELECT round(extract(epoch FROM(now()-max(finished_at)))/3600) FROM public.admin_automation_runs WHERE automation_slug='marketplace_variant_backfill' AND items_changed>0),-1),
    'link_worker_enabled',coalesce((SELECT enabled::int FROM public.admin_automations WHERE slug='marketplace_link_checker'),0),
    'link_worker_failures',coalesce((SELECT consecutive_failures FROM public.admin_automations WHERE slug='marketplace_link_checker'),0),
    'link_last_productive_hours',coalesce((SELECT round(extract(epoch FROM(now()-max(finished_at)))/3600) FROM public.admin_automation_runs WHERE automation_slug='marketplace_link_checker' AND items_changed>0),-1),
    'description_last_productive_hours',coalesce((SELECT round(extract(epoch FROM(now()-max(finished_at)))/3600) FROM public.admin_automation_runs WHERE automation_slug='marketplace_description_enhance' AND items_changed>0),-1),
    'variant_24h_examined',coalesce((SELECT sum(items_examined) FROM public.admin_automation_runs WHERE automation_slug='marketplace_variant_backfill' AND started_at>now()-interval '24 hours'),0),
    'variant_estimated_drain_hours',ceil(l.attributes_pending::numeric / greatest(coalesce((SELECT sum(items_examined) FROM public.admin_automation_runs WHERE automation_slug='marketplace_variant_backfill' AND started_at>now()-interval '24 hours'),0)::numeric/24,1)),
    'workers_no_progress_3',(SELECT count(*) FROM public.admin_automations a WHERE a.slug IN ('marketplace_variant_backfill','marketplace_link_checker','marketplace_description_enhance','marketplace_image_retry') AND CASE a.slug WHEN 'marketplace_variant_backfill' THEN l.attributes_pending>0 WHEN 'marketplace_link_checker' THEN l.link_stale_30d>0 WHEN 'marketplace_description_enhance' THEN l.no_description+l.thin_description+coalesce((SELECT sum(n) FROM boiler),0)>0 WHEN 'marketplace_image_retry' THEN EXISTS(SELECT 1 FROM public.image_assets WHERE optimization_status='failed') ELSE false END AND 3=(SELECT count(*) FROM (SELECT 1 FROM public.admin_automation_runs r WHERE r.automation_slug=a.slug AND r.finished_at IS NOT NULL ORDER BY r.started_at DESC LIMIT 3) z) AND NOT EXISTS (SELECT 1 FROM (SELECT r.items_changed,r.summary FROM public.admin_automation_runs r WHERE r.automation_slug=a.slug AND r.finished_at IS NOT NULL ORDER BY r.started_at DESC LIMIT 3) z WHERE z.items_changed>0 OR coalesce((z.summary#>>'{worker_metrics,terminal}')::int,0)>0)),
    'link_checker_24h_examined',coalesce((SELECT sum(items_examined) FROM public.admin_automation_runs WHERE automation_slug='marketplace_link_checker' AND started_at>now()-interval '24 hours'),0),
    'tagged',l.tagged,'brands_pending',(SELECT count(*) FROM public.marketplace_brands WHERE status='pending'),
    'guide_picks',(SELECT count(*) FROM public.guide_picks WHERE entity_type='marketplace' AND NOT is_orphaned),
    'enhance_queue',(SELECT count(*) FROM public.marketplace_enhance_queue)
  ), (SELECT coalesce(jsonb_agg(to_jsonb(by_source)),'[]'::jsonb) FROM (
    SELECT coalesce(nullif(source_type,''),'unknown') source_slug,count(*) active_count,
      count(*) FILTER(WHERE description='' OR department='other' OR merchant_id IS NULL OR coalesce(array_length(images,1),0)=0) defect_count,
      (count(*) FILTER(WHERE description='' OR department='other' OR merchant_id IS NULL OR coalesce(array_length(images,1),0)=0))::numeric/count(*) defect_rate
    FROM active_listings GROUP BY coalesce(nullif(source_type,''),'unknown')
  ) by_source) INTO v_stats,v_source_stats FROM l;`;
const failureMetrics = String.raw`CREATE OR REPLACE FUNCTION public.marketplace_image_failure_metrics()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH linked AS (
    SELECT DISTINCT ial.entity_id,ia.id,ia.optimization_status,ia.metadata
    FROM public.image_asset_links ial
    JOIN public.image_assets ia ON ia.id=ial.asset_id
    JOIN public.marketplace_listings ml ON ml.id=ial.entity_id
    WHERE ial.entity_type='marketplace_listing' AND ml.status='active'
  )
  SELECT jsonb_build_object(
    'image_opt_failed_total',count(DISTINCT entity_id) FILTER(
      WHERE optimization_status='failed'),
    'image_opt_retryable_failed',count(DISTINCT entity_id) FILTER(
      WHERE optimization_status='failed'
        AND CASE WHEN coalesce(metadata->>'optimization_attempts','') ~ '^\d+$'
          THEN (metadata->>'optimization_attempts')::int ELSE 0 END < 3),
    'image_opt_terminal_failed',count(DISTINCT entity_id) FILTER(
      WHERE optimization_status='failed'
        AND CASE WHEN coalesce(metadata->>'optimization_attempts','') ~ '^\d+$'
          THEN (metadata->>'optimization_attempts')::int ELSE 0 END >= 3)
  ) FROM linked;
$function$
`;

it('preserves every snapshot metric and source cohort with narrower fact materializations', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.marketplace_listings (
        id integer primary key, status text, source_type text, department text,
        description text, images text[], merchant_id integer, link_checked_at timestamptz,
        last_seen_at timestamptz, attributes_extracted_at timestamptz, content_rating text,
        subcategory_group text, subcategory text, tagged_at timestamptz, archived_reason text
      );
      create table public.image_assets (
        id integer primary key, width integer, height integer, optimization_status text,
        alt_text text, metadata jsonb
      );
      create table public.image_asset_links (entity_id integer, asset_id integer, entity_type text);
      create table public.marketplace_listing_sources (listing_id integer);
      create table public.marketplace_listing_variants (listing_id integer);
      create table public.marketplace_price_history (price_usd numeric);
      create table public.admin_automations (slug text, enabled boolean, consecutive_failures integer);
      create table public.admin_automation_runs (
        automation_slug text, finished_at timestamptz, started_at timestamptz,
        items_changed integer, items_examined integer, summary jsonb
      );
      create table public.marketplace_brands (status text);
      create table public.guide_picks (entity_type text, is_orphaned boolean);
      create table public.marketplace_enhance_queue (id integer);
      insert into marketplace_listings(id,status,source_type,department,description,images,merchant_id,content_rating)
      select i,'active','source-a','apparel',' Reused description ',array['image'],1,'sfw'
      from generate_series(1,7) i;
      insert into marketplace_listings(id,status,source_type,department,description,images,merchant_id,content_rating,subcategory_group,subcategory)
      values (8,'active','source-b','other','   ',null,null,'sfw','dildos','dildo'),
         (9,'active','source-b','apparel',null,array[]::text[],1,'sfw',null,null),
         (10,'inactive','source-b','other','Inactive',null,null,'adult',null,null),
         (11,'active','source-a','apparel','Unique product description',array['url'],1,'sfw',null,null);
      insert into image_assets values
       (1,400,500,'failed','', '{"optimization_attempts":"1"}'),
       (2,900,500,'failed','good', '{"optimization_attempts":"3"}'),
       (3,500,800,'optimized','good', null),
       (4,800,null,'failed',' ', '{"optimization_attempts":"not-number"}'),
       (5,500,500,'failed',null,null),
       (6,null,null,'cdn_optimized','good',null),
       (7,300,500,'failed','other',null);
      insert into image_asset_links values
       (1,1,'marketplace_listing'),(1,1,'marketplace_listing'),(1,2,'marketplace_listing'),
       (1,3,'marketplace_listing'),(2,4,'marketplace_listing'),(3,6,'marketplace_listing'),
       (10,5,'marketplace_listing'),(1,7,'venue');
      insert into marketplace_listing_sources values (1),(3);
      insert into marketplace_listing_variants values (1),(1),(2);
      insert into marketplace_price_history values (null),(42);
      insert into marketplace_brands values ('pending');
      insert into guide_picks values ('marketplace',false);
      insert into marketplace_enhance_queue values (1);
      insert into admin_automations values ('marketplace_variant_backfill',true,0),('marketplace_link_checker',false,2);
    `);
    await db.exec(failureMetrics);
    await db.exec(`
      create function public.run_marketplace_quality_snapshot()
      returns jsonb language plpgsql security definer set search_path to public
      set work_mem to '64MB' as $function$
      declare v_stats jsonb; v_source_stats jsonb; v_snapshot_id bigint;
      begin
        ${statsStatement}
        v_stats := v_stats || public.marketplace_image_failure_metrics();
        return jsonb_build_object('stats',v_stats,'sources',v_source_stats);
      end
      $function$;
    `);
    type Snapshot = {stats: Record<string,unknown>, sources: Array<{source_slug:string}>};
    const run = async () => {
      const {rows} = await db.query<{snapshot:Snapshot}>('select public.run_marketplace_quality_snapshot() as snapshot');
      const result = rows[0].snapshot;
      return { ...result, sources: [...result.sources].sort((a,b) => a.source_slug.localeCompare(b.source_slug)) };
    };
    const before = await run();
    expect(before.stats).toMatchObject({
      active_total: 10, boilerplate_rows: 7, boilerplate_groups: 1,
      no_description: 2, no_image: 2, safety_conflicts: 1,
      image_opt_failed: 3, // includes already linked inactive rows as before
      image_opt_failed_total: 2, image_opt_retryable_failed: 2,
      image_opt_terminal_failed: 1, // listing 1 has both failure types
      inactive_unexplained: 1,
    });
    await db.exec(patch);
    expect(await run()).toEqual(before);
    await db.exec(patch);
    expect(await run()).toEqual(before);
  } finally {
    await db.close();
  }
}, 30_000);
