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
import { DirectOwnership } from './DirectOwnership';

const registryKeys: Record<string, string> = {
  venue: 'venues',
  hotel: 'hotels',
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
  const [confirming, setConfirming] = useState<string>();
  const { context, content, link, invitations, invite } = useContactContext(
    ticket.id,
    useDebounce(search, 300),
  );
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
      {ticket.status !== 'spam' && (
        <section aria-label="Listing management" className="space-y-2 text-13">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">Listing management</h3>
            <Button
              size="sm"
              variant="ghost"
              disabled={invitations.isFetching}
              onClick={() => void invitations.refetch()}
            >
              Refresh
            </Button>
          </div>
          {invitations.isPending ? (
            <AdminTextSkeleton lines={2} />
          ) : invitations.isError ? (
            <p role="alert">Could not load listing management. Try refreshing.</p>
          ) : !invitations.data?.length ? (
            <p className="text-xs text-muted-foreground">
              Link a listing below to assign a verified account or invite the sender privately.
            </p>
          ) : (
            invitations.data.map((item) => {
              const key = [
                ticket.id,
                item.doc_id,
                item.entity_id,
                item.email,
                item.invitation_id,
                item.can_invite_sender,
              ].join(':');
              const resend =
                (item.can_resend || item.can_invite_sender) &&
                !!item.invitation_id &&
                (item.status === 'sent' || item.status === 'expired');
              const duration = item.origin === 'self_service' ? '24 hours' : '30 days';
              const pending = item.status === 'sent';
              const date = item.delivered_at ?? item.sent_at;
              return (
                <div
                  key={key}
                  className="space-y-2 rounded-element border border-border-hairline p-4 break-words"
                >
                  <p className="font-medium">
                    {item.title}
                    {item.city && ' · ' + item.city}
                  </p>
                  {item.managed ? (
                    <>
                      <p>Verified owner · {item.owner_email}</p>
                      {onInsert &&
                        item.email &&
                        item.owner_email?.toLowerCase() === item.email.toLowerCase() && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              onInsert(
                                'You can now manage ' +
                                  item.title +
                                  ' from your verified account. Sign in at https://queer.guide/hub/listings, choose “Edit listing” and select “Save changes” when you’re done.',
                              )
                            }
                          >
                            Insert management instructions
                          </Button>
                        )}
                    </>
                  ) : (
                    item.linked &&
                    confirming !== key && <DirectOwnership ticket={ticket.id} item={item} />
                  )}
                  {item.status && (
                    <>
                      <p>
                        {item.private_invitation && 'Private invitation · '}
                        {item.email}
                      </p>
                      <p>
                        Email ·{' '}
                        {item.delivery === 'accepted'
                          ? 'Accepted by mail provider'
                          : (item.delivery ?? 'Unknown')}
                        {date && (
                          <span className="block text-xs text-muted-foreground">
                            {item.delivered_at ? 'Delivered' : 'Queued'}{' '}
                            {new Date(date).toLocaleString()}
                          </span>
                        )}
                      </p>
                      <p>
                        Invitation ·{' '}
                        {pending
                          ? 'Awaiting acceptance'
                          : item.status === 'claimed'
                            ? 'Accepted'
                            : item.status}
                        {item.responded_at && ' · ' + new Date(item.responded_at).toLocaleString()}
                      </p>
                      {pending && item.expires_at && (
                        <p className="text-xs text-muted-foreground">
                          Expires {new Date(item.expires_at).toLocaleString()}
                        </p>
                      )}
                      {item.claim && <p>Management access · {item.claim}</p>}
                      {onInsert && !item.managed && pending && item.delivery === 'delivered' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            onInsert(
                              'To manage ' +
                                item.title +
                                ', open the separate invitation email and sign in or create a Queer Guide account' +
                                (item.private_invitation
                                  ? ' using the address that received the invitation'
                                  : '') +
                                '. Select “Take over this listing”. Once verified, visit https://queer.guide/hub/listings and choose “Edit listing”, then “Save changes”.',
                            )
                          }
                        >
                          Insert instructions in reply
                        </Button>
                      )}
                    </>
                  )}
                  {!item.managed &&
                    !item.status &&
                    !item.can_send &&
                    !item.can_invite_sender &&
                    ['venues', 'organizations', 'hotels'].includes(item.kind) && (
                      <p className="text-xs text-muted-foreground">
                        Invitation unavailable. Check the sender address and invitation eligibility.
                      </p>
                    )}
                  {!item.managed &&
                    (resend || (!item.status && (item.can_send || item.can_invite_sender))) &&
                    (confirming === key ? (
                      <>
                        <p>
                          {resend
                            ? 'Resend management invitation to'
                            : 'Send a separate 30-day management invitation to'}{' '}
                          <strong>{item.email}</strong>?{' '}
                          {resend
                            ? 'The previous link will stop working. The new link expires in ' +
                              duration +
                              '.'
                            : 'Access requires verification.'}
                        </p>
                        {item.can_invite_sender && (
                          <p>
                            The public contact details stay unchanged. Only an account with this
                            verified email can accept.
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            disabled={invite.isPending}
                            onClick={() =>
                              invite.mutate(item, { onSuccess: () => setConfirming(undefined) })
                            }
                          >
                            {invite.isPending
                              ? 'Sending…'
                              : resend
                                ? 'Confirm resend'
                                : 'Confirm send'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={invite.isPending}
                            onClick={() => setConfirming(undefined)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={invite.isPending}
                        onClick={() => {
                          invite.reset();
                          setConfirming(key);
                        }}
                      >
                        {resend
                          ? 'Resend invitation'
                          : item.can_invite_sender
                            ? 'Invite sender privately'
                            : 'Invite to manage'}
                      </Button>
                    ))}
                </div>
              );
            })
          )}
          {invite.isError && (
            <p role="alert" className="text-destructive">
              {invite.error.message}
            </p>
          )}
        </section>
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
