import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CopyableSnippet } from '@/components/ui/copyable-snippet';
import { ClaimOutreachPanel } from '@/components/hub/modules/ClaimOutreachPanel';
import { OrgCruisesPanel } from '@/components/hub/modules/OrgCruisesPanel';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { useAuth } from '@/hooks/useAuth';
import {
  useListingOwnership,
  useListingOwnershipAction,
  useListingOwnershipOptions,
  useListingWebsiteCheck,
  useListingWebsiteCode,
  useOwnedListing,
} from '@/hooks/useListingOwnership';
import {
  isOwnerListingType,
  listingPublicPath,
  type ListingOwnerClaim,
  type OwnedListing,
  type OwnerListingType,
} from '@/lib/listingOwnership';

function ActionFeedback({ action }: { action: ReturnType<typeof useListingOwnershipAction> }) {
  const { t } = useTranslation();
  return (
    <>
      {action.error && (
        <p role="alert" className="text-destructive">
          {action.error.message}
        </p>
      )}
      {action.isSuccess && <p role="status">{t('ownership.done', 'Saved successfully.')}</p>}
    </>
  );
}

function WebsiteProof({ type, id }: { type: OwnerListingType; id: string }) {
  const { t } = useTranslation();
  const code = useListingWebsiteCode();
  const check = useListingWebsiteCheck();
  const result = check.data?.status ?? code.data?.last_check?.result;
  const messages: Record<string, string> = {
    verified: t('ownership.website.result.verified', 'Verified. You can edit the listing now.'),
    pending: t(
      'ownership.website.result.pending',
      'We found your code. An admin will review your claim.',
    ),
    not_found: t(
      'ownership.website.result.not_found',
      'We did not find your code on the website. Changes can take a few minutes to appear.',
    ),
    fetch_failed: t(
      'ownership.website.result.fetch_failed',
      'We could not reach the website. Try again later.',
    ),
    unsafe_url: t(
      'ownership.website.result.unsafe_url',
      'This website cannot be checked automatically. Use the evidence form below.',
    ),
    too_many_checks: t(
      'ownership.website.result.too_many_checks',
      'Too many checks. Try again in an hour.',
    ),
  };
  const copy = {
    copyLabel: t('ownership.website.copy', 'Copy'),
    copiedLabel: t('ownership.website.copied', 'Copied'),
    failedMessage: t(
      'ownership.website.copyFailed',
      'Copying did not work. The text is selected; copy it yourself.',
    ),
  };
  return (
    <div className="grid gap-2 rounded-element bg-muted p-4">
      <h3 className="font-semibold">{t('ownership.website.title', 'Verify with my website')}</h3>
      <p>
        {t(
          'ownership.website.help',
          'Prove you run this listing by placing a personal code on its website. You need to be able to edit the site.',
        )}
      </p>
      {code.data ? (
        <>
          {code.data.needs_review && (
            <p>
              {t(
                'ownership.website.needsReview',
                'Even when we find your code, an admin reviews this claim before you can edit the listing.',
              )}
            </p>
          )}
          <CopyableSnippet
            label={t(
              'ownership.website.metaLabel',
              'Option 1: tag inside the <head> of the page {{website}}',
              { website: code.data.website },
            )}
            text={code.data.meta_tag}
            {...copy}
          />
          <CopyableSnippet
            label={t('ownership.website.fileUrlLabel', 'Option 2: file address')}
            text={code.data.well_known_url}
            {...copy}
          />
          <CopyableSnippet
            label={t('ownership.website.fileContentLabel', 'File content')}
            text={code.data.code}
            {...copy}
          />
          <Button
            type="button"
            onClick={() => check.mutate({ type, id })}
            disabled={check.isPending}
          >
            {t('ownership.website.check', 'Check my website')}
          </Button>
          {result && messages[result] && (
            <p role="status">
              {messages[result]}
              {result === 'pending' && check.data?.review_reason && (
                <>
                  {' '}
                  {t('ownership.website.reason', 'Reason: {{reason}}', {
                    reason: check.data.review_reason,
                  })}
                </>
              )}
            </p>
          )}
        </>
      ) : (
        <Button
          type="button"
          variant="outline"
          onClick={() => code.mutate({ type, id })}
          disabled={code.isPending}
        >
          {t('ownership.website.getCode', 'Get my code')}
        </Button>
      )}
      {(code.error ?? check.error) && (
        <p role="alert" className="text-destructive">
          {(code.error ?? check.error)?.message}
        </p>
      )}
    </div>
  );
}

function ClaimForm({
  type,
  id,
  name,
  onCancel,
}: {
  type: OwnerListingType;
  id: string;
  name: string;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const action = useListingOwnershipAction();
  const codeAction = useListingOwnershipAction();
  const options = useListingOwnershipOptions(type, id);
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [notes, setNotes] = useState('');
  function submit(event: FormEvent) {
    event.preventDefault();
    action.mutate({ kind: 'request', type, id, evidenceUrl, notes });
  }
  return (
    <form onSubmit={submit} className="grid gap-4 rounded-container border p-6">
      <h2 className="text-xl font-semibold">
        {t('ownership.claim', 'Claim listing')}: {name}
      </h2>
      {options.data?.domain_match && (
        <div className="grid gap-2 rounded-element bg-muted p-4">
          <p>
            {options.data.domain_instant
              ? t(
                  'ownership.domainMatchHelp',
                  "Your account email uses this listing's website domain. You can verify ownership right away.",
                )
              : t(
                  'ownership.domainReviewHelp',
                  "Your account email matches this listing's website. Send the claim and an admin will confirm it.",
                )}
          </p>
          <Button
            type="button"
            onClick={() => action.mutate({ kind: 'domainClaim', type, id })}
            disabled={action.isPending || action.isSuccess}
          >
            {options.data.domain_instant
              ? t('ownership.domainMatchVerify', 'Verify with my email domain')
              : t('ownership.domainReviewClaim', 'Claim with my email domain')}
          </Button>
        </div>
      )}
      {options.data?.code_available && options.data.listed_email_masked && (
        <div className="grid gap-2 rounded-element bg-muted p-4">
          <p>
            {t(
              'ownership.codeHelp',
              'Prove you run this listing: we send a one-time link to the email address on the listing. Open it within 24 hours with this account.',
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => codeAction.mutate({ kind: 'requestCode', type, id })}
            disabled={codeAction.isPending || codeAction.isSuccess}
          >
            {t('ownership.codeSend', 'Email a link to {{email}}', {
              email: options.data.listed_email_masked,
            })}
          </Button>
          {codeAction.isSuccess && (
            <p role="status">
              {t('ownership.codeSent', 'Link sent to {{email}}. It works for 24 hours.', {
                email: options.data.listed_email_masked,
              })}
            </p>
          )}
          {codeAction.error && (
            <p role="alert" className="text-destructive">
              {codeAction.error.message}
            </p>
          )}
        </div>
      )}
      {options.data?.website_proof_available && <WebsiteProof type={type} id={id} />}
      <p>
        {t(
          'ownership.evidenceHelp',
          'Provide an official source that shows your connection to this listing. An admin will verify your evidence before you can edit. Do not include passwords or identity documents.',
        )}
      </p>
      <label className="grid gap-2">
        {t('ownership.evidenceUrl', 'Official evidence URL')}
        <Input
          type="url"
          pattern="https://.*"
          maxLength={2000}
          required
          value={evidenceUrl}
          onChange={(event) => setEvidenceUrl(event.target.value)}
        />
      </label>
      <label className="grid gap-2">
        {t('ownership.evidenceNotes', 'Your role and how we can verify it')}
        <Textarea
          required
          minLength={20}
          maxLength={4000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </label>
      <ActionFeedback action={action} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={action.isPending || action.isSuccess}>
          {t('ownership.submit', 'Request verification')}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('common.close', 'Close')}
        </Button>
      </div>
    </form>
  );
}

function ListingForm({
  claim,
  listing,
  onClose,
}: {
  claim: ListingOwnerClaim;
  listing: OwnedListing;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const action = useListingOwnershipAction();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(listing.values).map(([key, value]) => [
        key,
        value == null ? '' : String(value),
      ]),
    ),
  );
  const [baseline, setBaseline] = useState(listing);
  const labels: Record<string, string> = {
    name: t('ownership.fields.name', 'Name'),
    title: t('ownership.fields.title', 'Title'),
    description: t('ownership.fields.description', 'Description'),
    website: t('ownership.fields.website', 'Website'),
    phone: t('ownership.fields.phone', 'Phone'),
    email: t('ownership.fields.email', 'Email'),
    address: t('ownership.fields.address', 'Address'),
    ticket_url: t('ownership.fields.ticket_url', 'Ticket URL'),
    start_date: t('ownership.fields.start_date', 'Start (ISO date with timezone)'),
    end_date: t('ownership.fields.end_date', 'End (ISO date with timezone)'),
    external_url: t('ownership.fields.external_url', 'Product URL'),
    price: t('ownership.fields.price', 'Price'),
    currency: t('ownership.fields.currency', 'Currency'),
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    const changes = Object.fromEntries(
      Object.entries(values)
        .filter(([key, value]) => value !== String(baseline.values[key] ?? ''))
        .map(([key, value]) => [key, value.trim() || null]),
    );
    if (!Object.keys(changes).length) return;
    action.mutate(
      { kind: 'update', claimId: claim.id, changes, updatedAt: baseline.updated_at },
      {
        onSuccess: (data) => {
          const saved = data as OwnedListing;
          setBaseline(saved);
          setValues(
            Object.fromEntries(
              Object.entries(saved.values).map(([key, value]) => [
                key,
                value == null ? '' : String(value),
              ]),
            ),
          );
        },
      },
    );
  }
  const dirty = Object.entries(values).some(
    ([key, value]) => value !== String(baseline.values[key] ?? ''),
  );
  return (
    <form onSubmit={submit} className="mt-4 grid gap-4">
      {Object.entries(values).map(([key, value]) => (
        <label key={key} className="grid gap-2">
          {labels[key] ?? key}
          {key === 'description' ? (
            <Textarea
              maxLength={20000}
              value={value}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            />
          ) : (
            <Input
              type={
                key === 'email'
                  ? 'email'
                  : ['website', 'ticket_url', 'external_url'].includes(key)
                    ? 'url'
                    : key === 'price'
                      ? 'number'
                      : 'text'
              }
              min={key === 'price' ? 0 : undefined}
              step={key === 'price' ? '0.01' : undefined}
              required={
                ['name', 'title', 'start_date'].includes(key) ||
                (key === 'address' && claim.entity_type === 'venues')
              }
              maxLength={2000}
              value={value}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            />
          )}
        </label>
      ))}
      <p className="text-sm text-muted-foreground">
        {t(
          'ownership.editHelp',
          'Changes publish immediately and are recorded. Ownership does not grant access to other listings or staff tools.',
        )}
      </p>
      <ActionFeedback action={action} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={action.isPending || !dirty}>
          {t('ownership.save', 'Save changes')}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('common.close', 'Close')}
        </Button>
        <Button variant="outline" asChild>
          <LocalizedLink to={listingPublicPath(claim.entity_type, baseline.slug)}>
            {t('ownership.view', 'View listing')}
          </LocalizedLink>
        </Button>
      </div>
    </form>
  );
}

function OwnedListingEditor({ claim, onClose }: { claim: ListingOwnerClaim; onClose: () => void }) {
  const { t } = useTranslation();
  const query = useOwnedListing(claim.id);
  if (query.isPending) return <p role="status">{t('ownership.loading', 'Loading listings…')}</p>;
  if (query.error)
    return (
      <div role="alert">
        {query.error.message}{' '}
        <Button variant="outline" onClick={() => query.refetch()}>
          {t('ownership.reload', 'Reload')}
        </Button>
      </div>
    );
  return (
    <>
      <Button variant="outline" onClick={() => query.refetch()}>
        {t('ownership.reload', 'Reload latest version')}
      </Button>
      <ListingForm
        key={query.data.updated_at}
        claim={claim}
        listing={query.data}
        onClose={onClose}
      />
    </>
  );
}

function ClaimCard({
  claim,
  review = false,
  crm = false,
}: {
  claim: ListingOwnerClaim;
  review?: boolean;
  crm?: boolean;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [showCruises, setShowCruises] = useState(false);
  const [notes, setNotes] = useState('');
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const action = useListingOwnershipAction();
  return (
    <article className="grid gap-4 rounded-container border p-6">
      <h3 className="text-lg font-semibold">{claim.listing_name}</h3>
      <p className="text-sm">
        {t(`ownership.types.${claim.entity_type}`, claim.entity_type)} ·{' '}
        {t(`ownership.status.${claim.status}`, claim.status)}
      </p>
      {claim.review_notes && <p>{claim.review_notes}</p>}
      {review ? (
        <>
          {crm && (
            <div className="flex flex-wrap gap-4">
              <Link className="underline" to={`/admin/postfach?view=crm&member=${claim.user_id}`}>
                Claimant relationship
              </Link>
              {claim.entity_type === 'organizations' && (
                <Link className="underline" to={`/admin/postfach?view=crm&org=${claim.entity_id}`}>
                  Business relationship
                </Link>
              )}
            </div>
          )}
          {claim.listing_slug ? (
            <LocalizedLink
              className="underline"
              to={listingPublicPath(claim.entity_type, claim.listing_slug)}
            >
              {t('ownership.view', 'View listing')}
            </LocalizedLink>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('ownership.listingGone', 'Listing no longer published')}
            </p>
          )}
          <p className="break-all text-sm">
            {t('ownership.claimant', 'Claimant')}: {claim.user_id}
          </p>
          <p className="break-all text-sm">
            {t('ownership.accountEmail', 'Verified account email')}: {claim.contact_email}
          </p>
          <a
            className="underline break-all"
            href={claim.evidence_url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('ownership.evidence', 'Review official evidence')}
          </a>
          <p className="whitespace-pre-wrap break-words">{claim.evidence_notes}</p>
          {(claim.status === 'pending' || claim.status === 'verified') && (
            <>
              <label className="grid gap-2">
                {t('ownership.reviewNotes', 'Verification findings / reason')}
                <Textarea
                  minLength={10}
                  maxLength={4000}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </label>
              <p className="text-sm text-muted-foreground">
                {t(
                  'ownership.reviewHelp',
                  'Independently confirm the claimant controls the listing using its official contact details. Record what you verified. Never approve your own claim.',
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                {(claim.status === 'pending'
                  ? (['verified', 'rejected'] as const)
                  : (['revoked'] as const)
                ).map((decision) => (
                  <Button
                    key={decision}
                    variant={decision === 'verified' ? 'default' : 'outline'}
                    disabled={
                      action.isPending || notes.trim().length < 10 || claim.user_id === user?.id
                    }
                    onClick={() =>
                      action.mutate({ kind: 'review', claimId: claim.id, decision, notes })
                    }
                  >
                    {t(
                      `ownership.decisions.${decision}`,
                      {
                        verified: 'Verify owner',
                        rejected: 'Decline claim',
                        revoked: 'Revoke access',
                      }[decision],
                    )}
                  </Button>
                ))}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          {claim.status === 'verified' && (
            <Button variant="outline" onClick={() => setEditing(!editing)}>
              {t('ownership.edit', 'Edit listing')}
            </Button>
          )}
          {editing && claim.status === 'verified' && (
            <OwnedListingEditor claim={claim} onClose={() => setEditing(false)} />
          )}
          {claim.status === 'verified' && claim.entity_type === 'organizations' && (
            <>
              <Button
                variant="outline"
                aria-expanded={showCruises}
                onClick={() => setShowCruises(!showCruises)}
              >
                {t('ownership.cruises.toggle')}
              </Button>
              {showCruises && <OrgCruisesPanel organizationId={claim.entity_id} />}
            </>
          )}
          {['pending', 'verified'].includes(claim.status) && (
            <div className="flex flex-wrap items-center gap-2">
              {confirmWithdraw ? (
                <>
                  <span>
                    {t('ownership.withdrawConfirm', 'Withdraw claim and remove your edit access?')}
                  </span>
                  <Button
                    variant="outline"
                    disabled={action.isPending}
                    onClick={() => action.mutate({ kind: 'withdraw', claimId: claim.id })}
                  >
                    {t('ownership.confirmWithdraw', 'Confirm withdrawal')}
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmWithdraw(false)}>
                    {t('common.cancel', 'Cancel')}
                  </Button>
                </>
              ) : (
                <Button variant="ghost" onClick={() => setConfirmWithdraw(true)}>
                  {t('ownership.withdraw', 'Withdraw claim')}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      <ActionFeedback action={action} />
    </article>
  );
}

export function ListingsModule({
  review = false,
  crm = false,
}: {
  review?: boolean;
  crm?: boolean;
}) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const { isAdmin, loading: rolesLoading } = useAdminRoles();
  const [page, setPage] = useState(0);
  const type = params.get('type');
  const id = params.get('id');
  const name = params.get('name') ?? t('ownership.selected', 'Selected listing');
  const target =
    isOwnerListingType(type) &&
    id &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      ? { type, id }
      : null;
  const status = params.get('status') ?? 'all';
  const query = useListingOwnership(
    review && isAdmin,
    page,
    crm ? { status, target } : undefined,
    !review || isAdmin,
  );
  const targetClaim = query.data?.find(
    (claim) => claim.entity_type === type && claim.entity_id === id,
  );
  return (
    <section className="grid gap-6 py-6">
      <header className="grid gap-2">
        <h1 className="font-display text-2xl font-semibold">
          {review
            ? t('ownership.reviewTitle', 'Ownership review')
            : t('ownership.title', 'My listings')}
        </h1>
        <p className="text-muted-foreground">
          {t(
            'ownership.intro',
            'Manage listings after ownership verification. Open a listing and choose “Claim or manage listing” to request access.',
          )}
        </p>
      </header>
      {!review && isAdmin && (
        <LocalizedLink className="underline" to="/admin/ownership">
          {t('ownership.reviewTitle', 'Ownership review')}
        </LocalizedLink>
      )}
      {review && !rolesLoading && isAdmin && <ClaimOutreachPanel />}
      {crm && isAdmin && (
        <div className="flex flex-wrap items-center gap-4">
          <label className="text-sm">
            Claim status{' '}
            <select
              value={status}
              className="rounded-element border border-input bg-background p-2"
              onChange={(event) => {
                const next = new URLSearchParams(params);
                next.set('status', event.target.value);
                setPage(0);
                setParams(next);
              }}
            >
              {['all', 'pending', 'verified', 'rejected', 'revoked', 'withdrawn'].map((value) => (
                <option key={value} value={value}>
                  {value === 'all' ? 'All statuses' : value}
                </option>
              ))}
            </select>
          </label>
          {target && (
            <Link to="/admin/postfach?view=crm&section=claims" className="text-sm underline">
              All ownership claims
            </Link>
          )}
        </div>
      )}
      {query.isPending && (!review || rolesLoading || isAdmin) && (
        <p role="status">{t('ownership.loading', 'Loading listings…')}</p>
      )}
      {query.error && (
        <div role="alert">
          {query.error.message}{' '}
          <Button onClick={() => query.refetch()}>{t('ownership.reload', 'Reload')}</Button>
        </div>
      )}
      {!review &&
        !query.isPending &&
        !query.error &&
        target &&
        (!targetClaim || ['rejected', 'withdrawn'].includes(targetClaim.status)) && (
          <ClaimForm key={`${type}:${id}`} {...target} name={name} onCancel={() => setParams({})} />
        )}
      {!review && params.has('type') && !target && (
        <p role="alert">
          {t('ownership.invalidTarget', 'Invalid listing link. Open the listing and try again.')}
        </p>
      )}
      {query.data?.length === 0 && (
        <p>
          {t(
            review ? 'ownership.reviewEmpty' : 'ownership.empty',
            review && !crm
              ? 'No claims awaiting review or currently verified.'
              : 'No ownership claims yet.',
          )}
        </p>
      )}
      {(!review || (!rolesLoading && isAdmin)) &&
        query.data?.map((claim) => (
          <ClaimCard key={claim.id} claim={claim} review={review} crm={crm} />
        ))}
      {(page > 0 || query.data?.length === 50) && (
        <nav aria-label={t('ownership.pages', 'Listing pages')} className="flex gap-2">
          <Button
            variant="outline"
            disabled={page === 0 || query.isPending}
            onClick={() => setPage(page - 1)}
          >
            {t('common.previous', 'Previous')}
          </Button>
          <Button
            variant="outline"
            disabled={query.isPending || (query.data?.length ?? 0) < 50}
            onClick={() => setPage(page + 1)}
          >
            {t('common.next', 'Next')}
          </Button>
        </nav>
      )}
    </section>
  );
}
