import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useContactContext } from '@/hooks/useContactCenter';
import { useDebounce } from '@/hooks/useDebounce';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { detailHref } from '@/lib/searchRoutes';
import { cmsEditPath } from '@/lib/cmsLinks';
import type { ContactTicket } from '@/lib/contactCenter';
import { fetchAdminUsers } from '@/lib/adminUsers';
import { UserDetailSheet } from '@/components/admin/users/UserDetailSheet';
const registryKeys: Record<string, string> = {
  venue: 'venues',
  event: 'events',
  city: 'cities',
  country: 'countries',
  organization: 'organizations',
  news: 'news_articles',
  personality: 'personalities',
  marketplace: 'marketplace_listings',
  guide: 'guides',
};
export default function ContactContextPanel({
  ticket,
  onInsert,
}: {
  ticket: ContactTicket;
  onInsert?: (text: string) => void;
}) {
  const [search, setSearch] = useState(
    ticket.source_type === 'contact' ? ticket.sender.split('<', 1)[0].trim() : '',
  );
  const [showAccount, setShowAccount] = useState(false);
  const { context, content, link } = useContactContext(ticket.id, useDebounce(search, 300));
  const account = context.data?.account;
  type AccountRow = NonNullable<Parameters<typeof UserDetailSheet>[0]['user']>;
  const accountDetail = useQuery({
    queryKey: ['contact-center-account', account?.user_id],
    enabled: showAccount && !!account,
    queryFn: async () => {
      const result = await fetchAdminUsers<AccountRow>({
        p_ids: [account!.user_id],
        p_per_page: 1,
      });
      if (!result.data[0]) throw new Error('Account unavailable.');
      return result.data[0];
    },
  });
  return (
    <section
      aria-label="Customer and content context"
      className="mt-6 space-y-6 border-t border-border-hairline pt-4"
    >
      <div>
        <h3 className="text-13 font-semibold">Requester</h3>
        {context.isPending ? (
          <AdminTextSkeleton lines={2} />
        ) : context.isError ? (
          <p role="alert" className="text-13">
            Could not load requester context.
          </p>
        ) : account ? (
          <div className="mt-2 space-y-2 text-13">
            <p>{account.display_name || account.username || 'Member account'}</p>
            <p className="text-xs text-muted-foreground">
              {account.provenance === 'authenticated_submitter'
                ? 'Submitted while signed in'
                : 'Email matches account; sender identity unverified'}
            </p>
            <Button size="sm" variant="outline" onClick={() => setShowAccount(true)}>
              Open user account
            </Button>
          </div>
        ) : (
          <p className="mt-2 text-13 text-muted-foreground">No linked member account.</p>
        )}
        {showAccount && accountDetail.isPending && <AdminTextSkeleton lines={2} />}
        {showAccount && accountDetail.isError && (
          <p role="alert" className="text-13">
            Could not load account.
          </p>
        )}
        {accountDetail.data && (
          <UserDetailSheet
            user={accountDetail.data}
            open={showAccount}
            onOpenChange={setShowAccount}
            onUserUpdated={() => void accountDetail.refetch()}
          />
        )}
      </div>
      {!!context.data?.related_tickets.length && (
        <div>
          <h3 className="text-13 font-semibold">Previous requests</h3>
          <ul className="mt-2 space-y-2">
            {context.data.related_tickets.map((other) => (
              <li key={other.id}>
                <Link
                  className="block text-13 underline"
                  to={`/admin/postfach?view=all&ticket=${other.id}`}
                >
                  #{other.number} · {other.subject}
                </Link>
                <span className="text-xs text-muted-foreground">{other.status}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="text-13 font-semibold">Content context</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Link public records to ground AI replies. Linking does not change or publish content.
        </p>
        <Input
          className="mt-2"
          aria-label="Search related content"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Venue, city, article…"
          maxLength={120}
        />
        {content.isPending ? (
          <AdminTextSkeleton lines={3} />
        ) : content.isError ? (
          <p role="alert" className="text-13">
            Could not load content.
          </p>
        ) : (
          <ul className="mt-2 space-y-4">
            {content.data?.map((item) => {
              const href = detailHref({
                type: item.entity_type,
                slug: item.slug,
                id: item.entity_id,
                title: item.title,
              });
              const edit = cmsEditPath(registryKeys[item.entity_type], item.entity_id);
              return (
                <li key={item.doc_id} className="space-y-2 text-13">
                  <p className="break-words font-medium">{item.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.entity_type}
                    {item.linked ? ' · Linked' : ''}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {href && (
                      <a href={href} target="_blank" rel="noreferrer" className="underline">
                        View public page
                      </a>
                    )}
                    {edit && (
                      <Link to={edit} target="_blank" className="underline">
                        Edit content
                      </Link>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={link.isPending}
                      onClick={() => link.mutate({ doc: item.doc_id, remove: !!item.linked })}
                    >
                      {item.linked ? 'Unlink' : 'Link to ticket'}
                    </Button>
                    {href && onInsert && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onInsert(`${item.title}: https://queer.guide${href}`)}
                      >
                        Insert link in reply
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {content.isSuccess && !content.data?.length && (
          <p className="mt-2 text-13 text-muted-foreground">
            Search by name to find public content.
          </p>
        )}
        {link.isError && (
          <p role="alert" className="text-13 text-destructive">
            {link.error.message}
          </p>
        )}
      </div>
    </section>
  );
}
