import { UsersRound } from '@/components/icons';
import type { ContentTypeConfig, FieldConfig } from '@/types/cms';

export const groupFields: FieldConfig[] = [
  {
    name: 'name',
    label: 'Group name',
    type: 'text',
    required: true,
    group: 'basic',
    searchable: true,
    sortable: true,
  },
  {
    name: 'description',
    label: 'Description',
    type: 'richtext',
    group: 'basic',
    colSpan: 2,
    helpText: 'What the group is for. Visitors read this before deciding to join.',
  },
  { name: 'tags', label: 'Tags', type: 'unified_tag', group: 'basic' },
  {
    name: 'is_private',
    label: 'Private group',
    type: 'boolean',
    group: 'settings',
    helpText:
      'Membership privacy, not page publishing. Private: people must request to join, only organisers see the member list, and posts, meetups and chat stay with members. Public: anyone can join directly and see who is a member; posts and chat are still members-only.',
  },
  {
    name: 'rules',
    label: 'Group rules',
    type: 'textarea',
    group: 'settings',
    colSpan: 2,
    placeholder: 'e.g. Be kind. No photos of members without consent. Keep chat on topic.',
    helpText:
      'Shown to visitors before they join and to members under "Rules and privacy". Organisers cannot edit these themselves after creating the group.',
  },
  {
    name: 'member_count',
    label: 'Member count',
    type: 'number',
    group: 'settings',
    readOnly: true,
    sortable: true,
    helpText: 'Counted from memberships; moderate members from the group page (Members tab).',
  },
  { name: 'image_url', label: 'Group image', type: 'image', group: 'media' },
];

export const communityGroupsContentType: ContentTypeConfig = {
  id: 'community_groups',
  tableName: 'community_groups',
  primaryKey: 'id',
  titleField: 'name',
  descriptionField: 'description',
  imageField: 'image_url',
  icon: UsersRound,
  label: { singular: 'Group', plural: 'Groups' },
  color: 'hsl(var(--foreground))',
  fields: groupFields,
  defaults: { is_private: false },
  // Privacy, join policy, member visibility and rules all follow from the same
  // two columns, so they share one tab instead of being split across three.
  fieldGroupOrder: ['basic', 'settings', 'media'],
  fieldGroupLabels: { basic: 'Purpose', settings: 'Membership & rules', media: 'Image' },
  admin: {
    requestsRoute: '/admin/content/community_groups/requests',
    duplicatesRoute: '/admin/duplicates',
    dedup: {
      searchType: 'group',
      metaTable: 'community_groups',
      metaCols: 'id, quality_score:member_count, is_featured:featured, created_at',
      mergePath: 'entities',
    },
  },
  // `archived_at` added in 20261029100000 — see hotel.ts.
  merge: { column: 'duplicate_of_id', label: 'Merged' },
  lifecycle: {
    type: 'group',
    archive: { column: 'archived_at', predicate: 'present', label: 'Archived' },
  },
  // `/people/groups/:groupId` is id-keyed, not slug-keyed. An archived group still
  // resolves, so only the id is required.
  publicPath: (row) => (row.id ? `/meet/groups/${row.id}` : null),
};
