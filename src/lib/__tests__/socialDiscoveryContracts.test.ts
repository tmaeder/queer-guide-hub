import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { imageAttachment } from '@/components/messaging/chat/chatImage';
import type { Message } from '@/hooks/useMessaging';

const migrations = join(process.cwd(), 'supabase', 'migrations');
const foundation = readFileSync(
  join(migrations, '99991798619411_social_discovery_foundation.sql'),
  'utf8',
);
const graph = readFileSync(join(migrations, '99991798619418_social_discovery_graph.sql'), 'utf8');
const safety = readFileSync(join(migrations, '99991798619425_social_discovery_safety.sql'), 'utf8');

describe('social discovery safety contracts', () => {
  it('uses auth IDs for eligibility and profile IDs for reports', () => {
    expect(foundation).toMatch(
      /profile_id_for_uid[\s\S]*from public\.profiles where user_id = p_user_id/i,
    );
    expect(foundation).toMatch(/is_intimate_eligible_uid[\s\S]*dating_private\.discoverable/i);
    expect(foundation).toMatch(/intimate_report[\s\S]*profile_id_for_uid/i);
  });

  it('makes message writes block, moderation, consent and expiry aware', () => {
    const canMessage = foundation.slice(foundation.indexOf('function public.can_message'));
    expect(canMessage).toMatch(/public\.is_blocked\(p_user_id, cp\.user_id\)/i);
    expect(canMessage).toMatch(/moderation_status = 'approved'/i);
    expect(canMessage).toMatch(/ended_at is not null/i);
    expect(canMessage).toMatch(/status <> ''open'' or ends_at <= now\(\)/i);
    expect(foundation).toMatch(/with check \([\s\S]*public\.can_message\(conversation_id/i);
  });

  it('keeps playlist transitions locked, versioned and provider neutral', () => {
    expect(foundation).toMatch(/where id=p_session_id for update/i);
    expect(foundation).toMatch(/v_session\.version<>p_expected_version/i);
    expect(foundation).toContain("'STALE_VERSION'");
    expect(foundation).toContain("'WRONG_TURN'");
    expect(foundation).toMatch(/provider_refs jsonb not null/i);
    expect(foundation).toMatch(/turn_deadline=now\(\)\+interval '48 hours'/i);
  });

  it('requires every side of couple discovery consent', () => {
    const cardsStart = safety.indexOf('function public.people_discovery_cards');
    const cards = safety.slice(
      cardsStart,
      safety.indexOf('function public.wing_candidate_cards', cardsStart),
    );
    expect(cards).toMatch(/accept_couple_profiles/i);
    expect(cards.match(/joint_discovery_enabled/g)?.length).toBeGreaterThanOrEqual(2);
    expect(cards.match(/discovery_mode in\('joint_only','both'\)/g)?.length).toBe(3);
    expect(cards).toContain('dating_private.pair_ok(vm.uid,l.user_a_id)');
    expect(cards).toContain('dating_private.pair_ok(vm.uid,l.user_b_id)');
    expect(cards.match(/public\.is_blocked/g)?.length).toBeGreaterThanOrEqual(3);
    expect(cards.match(/is_intimate_eligible_uid/g)?.length).toBe(2);
  });

  it('enforces mixer expiry at authorization time, not just cleanup time', () => {
    expect(graph).toMatch(/check\(ends_at=starts_at\+interval '48 hours'\)/i);
    expect(graph).toMatch(/v_room\.ends_at<=now\(\)/i);
    expect(foundation).toMatch(/mixer_rooms[\s\S]*ends_at <= now\(\)/i);
  });

  it('requires the safe-space quorum and invalidates disputes immediately', () => {
    const qualified = safety.slice(safety.indexOf('function public.safe_space_is_qualified'));
    expect(qualified).toMatch(/count\(distinct a\.attester_id\)/i);
    expect(qualified).toMatch(/>=2/);
    expect(qualified).toMatch(/moderator','verified_organization/);
    expect(qualified).toMatch(/a\.verdict in\('unsafe','disputed'\)/i);
    expect(qualified).toMatch(/interval '180 days'/i);
  });

  it('publishes durable state and keeps broadcast-only hints out of the schema', () => {
    expect(safety).toMatch(/create table if not exists public\.social_realtime_events/i);
    for (const field of [
      'type',
      'version',
      'event_id',
      'occurred_at',
      'actor_id',
      'resource_id',
      'payload',
    ]) {
      expect(safety).toContain(field);
    }
    expect(safety).not.toMatch(/turn_drafting|typing_indicator/);
  });
});

describe('private chat attachment compatibility', () => {
  const message = (attachment: Record<string, unknown>): Message => ({
    id: 'm',
    conversation_id: 'c',
    sender_id: 'u',
    content: '',
    message_type: 'image',
    created_at: '',
    updated_at: '',
    edited_at: null,
    deleted_at: null,
    reply_to_id: null,
    attachments: [attachment],
    metadata: null,
  });

  it('accepts new private object references without a permanent URL', () => {
    expect(
      imageAttachment(
        message({ bucket: 'chat-private', path: 'u/c/o', object_id: 'o', width: 10, height: 20 }),
      ),
    ).toEqual({
      bucket: 'chat-private',
      path: 'u/c/o',
      objectId: 'o',
      url: undefined,
      width: 10,
      height: 20,
    });
  });

  it('continues rendering grandfathered public media', () => {
    expect(imageAttachment(message({ url: 'https://legacy.example/photo.webp' }))?.url).toBe(
      'https://legacy.example/photo.webp',
    );
  });
});
