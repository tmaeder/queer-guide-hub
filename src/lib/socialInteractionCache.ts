import type { QueryClient } from '@tanstack/react-query';

export function invalidateRelationshipQueries(queryClient: QueryClient, userId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['user-relationships', userId] }),
    queryClient.invalidateQueries({ queryKey: ['friend-ids', userId] }),
    queryClient.invalidateQueries({ queryKey: ['online-friends-heartbeat', userId] }),
    queryClient.invalidateQueries({ queryKey: ['friend-profiles'] }),
    queryClient.invalidateQueries({ queryKey: ['social-summary'] }),
    queryClient.invalidateQueries({ queryKey: ['inbox-feed', userId] }),
    queryClient.invalidateQueries({ queryKey: ['inbox-unread', userId] }),
  ]);
}

export function invalidateGroupQueries(queryClient: QueryClient) {
  return Promise.all(
    [
      'groups',
      'user-groups',
      'group-members',
      'group-join-requests',
      'group-invite',
      'group-invitation-review',
      'social-summary',
      'inbox-feed',
      'inbox-unread',
    ].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
  );
}
