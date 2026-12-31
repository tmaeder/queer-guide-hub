import { untypedFrom } from '@/integrations/supabase/untyped';

export const PROGRAMME_CHILD_SNAPSHOT_FIELDS =
  'id,parent_event_id,updated_at,is_public,seo_indexable,safety_gated,gated_location_private,duplicate_of_id,age_restriction,review_status,relationship:field_provenance->parent_event_id';

export interface ProgrammeChildSnapshot {
  id: string;
  parent_event_id: string | null;
  updated_at: string | null;
  is_public: boolean;
  seo_indexable: boolean;
  safety_gated: boolean;
  gated_location_private: boolean;
  duplicate_of_id: string | null;
  age_restriction: string | null;
  review_status: string;
  relationship: { at?: string; value?: string | null; source?: string } | null;
}

export function canDetachProgrammeChild(snapshot: ProgrammeChildSnapshot): boolean {
  const relation = snapshot.relationship;
  return (
    Boolean(snapshot.parent_event_id && snapshot.updated_at && relation?.source && relation?.at) &&
    relation?.value === snapshot.parent_event_id &&
    Number.isFinite(Date.parse(relation?.at ?? '')) &&
    snapshot.is_public === true &&
    snapshot.seo_indexable === true &&
    snapshot.safety_gated === false &&
    snapshot.gated_location_private === false &&
    snapshot.duplicate_of_id === null &&
    snapshot.age_restriction === null &&
    snapshot.review_status === 'approved'
  );
}

export async function detachProgrammeChild(snapshot: ProgrammeChildSnapshot): Promise<void> {
  if (!canDetachProgrammeChild(snapshot)) {
    throw new Error('The current programme relationship cannot be safely detached.');
  }
  // Match the existing parent and exact trigger-written provenance, not a timestamp
  // alone: events.updated_at is not advanced by every writer.
  const { data, error } = await untypedFrom('events')
    .update({ parent_event_id: null })
    .eq('id', snapshot.id)
    .eq('parent_event_id', snapshot.parent_event_id!)
    .eq('updated_at', snapshot.updated_at!)
    .eq('field_provenance->parent_event_id->>at', snapshot.relationship!.at!)
    .eq('field_provenance->parent_event_id->>value', snapshot.parent_event_id!)
    .eq('field_provenance->parent_event_id->>source', snapshot.relationship!.source!)
    .eq('is_public', true)
    .eq('seo_indexable', true)
    .eq('safety_gated', false)
    .eq('gated_location_private', false)
    .is('duplicate_of_id', null)
    .is('age_restriction', null)
    .eq('review_status', 'approved')
    .select('id,parent_event_id')
    .single();
  if (error || data?.id !== snapshot.id || data.parent_event_id !== null) {
    throw new Error(
      'The relationship changed, access was denied, or the result was not confirmed. Reload before trying again.',
    );
  }
}
