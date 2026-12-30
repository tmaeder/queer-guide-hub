#!/usr/bin/env npx tsx
/**
 * Discover milestone links for organizations, venues, events and related news.
 * Exact unique names in a title are reversible mechanical fixes; description
 * matches are proposals. Dry-run is the default; pass --apply to write.
 */
import { execFileSync } from 'node:child_process';

const PROJECT = 'xqeacpakadqfxjxjcewc';
const APPLY = process.argv.includes('--apply');
const PUBLISHED_ONLY = process.argv.includes('--published-only');

function token(): string {
  if (process.env.SUPABASE_PAT) return process.env.SUPABASE_PAT;
  const raw = execFileSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-w'], {
    encoding: 'utf8',
  }).trim();
  return Buffer.from(raw.replace(/^go-keyring-base64:/, ''), 'base64').toString('utf8');
}

async function sql(query: string): Promise<Array<Record<string, unknown>>> {
  const response = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (!response.ok)
    throw new Error(`Management API ${response.status}: ${(await response.text()).slice(0, 500)}`);
  return response.json();
}

const configs = [
  {
    type: 'organization',
    table: 'organizations',
    name: 'name',
    scope: "coalesce(status,'active')<>'archived'",
    role: 'organizer',
  },
  {
    type: 'venue',
    table: 'venues',
    name: 'name',
    scope: 'duplicate_of_id is null',
    role: 'location',
  },
  {
    type: 'event',
    table: 'events',
    name: 'title',
    scope: 'duplicate_of_id is null',
    role: 'subject',
  },
  {
    type: 'news',
    table: 'news_articles',
    name: 'title',
    scope: 'duplicate_of_id is null',
    role: 'coverage',
  },
] as const;

async function main() {
  console.log(`Milestone entity-link discovery (${APPLY ? 'APPLY' : 'DRY RUN'})`);
  for (const config of configs) {
    const scope = PUBLISHED_ONLY ? "and m.status='published'" : '';
    const common = `
      with names as (
        select id,btrim(${config.name}) entity_name,lower(btrim(${config.name})) folded,
          count(*) over(partition by lower(btrim(${config.name}))) name_count
        from ${config.table}
        where ${config.scope} and nullif(btrim(${config.name}),'') is not null
          and length(btrim(${config.name}))>=5
      ), hits as (
        select m.id milestone_id,n.id entity_id,n.entity_name,
          case when lower(m.title) ~ ('(^|[^[:alnum:]])'||regexp_replace(n.folded,'([.\\+*?\\[\\](){}|^$])','\\\\\\1','g')||'([^[:alnum:]]|$)')
               then 'title' else 'description' end matched_field
        from milestones m join names n on n.name_count=1
          and (lower(m.title)||' '||lower(coalesce(m.description,''))) ~
            ('(^|[^[:alnum:]])'||regexp_replace(n.folded,'([.\\+*?\\[\\](){}|^$])','\\\\\\1','g')||'([^[:alnum:]]|$)')
        where m.duplicate_of_id is null ${scope}
      )`;
    const counts = await sql(
      `${common} select matched_field,count(*) from hits group by matched_field order by matched_field`,
    );
    console.log(config.type, counts);
    if (!APPLY) continue;

    await sql(`${common}
      insert into milestone_links(milestone_id,entity_type,entity_id,role_kind,sort_order)
      select milestone_id,'${config.type}',entity_id,'${config.role}',0 from hits h
      where matched_field='title' and not exists(select 1 from milestone_links l
        where l.milestone_id=h.milestone_id and l.entity_type='${config.type}' and l.entity_id=h.entity_id)
      on conflict(milestone_id,entity_type,entity_id) do nothing`);
    await sql(`${common}
      insert into milestone_link_proposals
        (milestone_id,entity_type,entity_id,matched_name,matched_field,confidence,proposed_role_kind,score)
      select milestone_id,'${config.type}',entity_id,entity_name,'description','medium','${config.role}',.8
      from hits h where matched_field='description'
      on conflict(milestone_id,entity_type,entity_id) do nothing`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
