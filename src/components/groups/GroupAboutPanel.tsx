import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';

interface GroupAboutPanelProps {
  isPrivate: boolean;
  rules: string | null | undefined;
  lastActivityAt?: string | null;
  createdAt: string;
  /** Organisers we could read; null when the visitor cannot see members. */
  organisers: { name: string; role: string }[] | null;
  /** Members have already joined: the panel becomes reference, not a pitch. */
  isMember?: boolean;
  /** Organisers (group admin/moderator) get a setup task when rules are missing. */
  canManage?: boolean;
}

const longDate = (iso: string, language?: string) =>
  new Date(iso).toLocaleDateString(language, { year: 'numeric', month: 'long', day: 'numeric' });

/**
 * What a visitor needs before joining: who runs the group, whether it is
 * active, what joining makes visible, and the rules. The visibility lines
 * restate the database policies (group_memberships / group_posts RLS):
 * a public group's member list is readable by anyone; a private group's only
 * by its organisers; posts by members only.
 *
 * For members the same facts are reference material, so the panel renders
 * collapsed under "Rules and privacy" and the page leads with activity.
 */
export function GroupAboutPanel({
  isPrivate,
  rules,
  lastActivityAt,
  createdAt,
  organisers,
  isMember = false,
  canManage = false,
}: GroupAboutPanelProps) {
  const { t, i18n } = useTranslation();
  const activity = lastActivityAt || createdAt;
  const trimmedRules = rules?.trim();

  const body = (
    <>
      <dl className="grid gap-2 text-sm">
        {organisers && (
          <div>
            <dt className="font-bold">{t('pages.groupDetail.about.organisers', 'Organisers')}</dt>
            <dd className="text-muted-foreground">
              {organisers.length > 0
                ? organisers.map((o) => o.name).join(', ')
                : t('pages.groupDetail.about.noOrganisers', 'No organisers are listed.')}
            </dd>
          </div>
        )}
        <div>
          <dt className="font-bold">{t('pages.groupDetail.about.activity', 'Last activity')}</dt>
          <dd className="text-muted-foreground">
            <time dateTime={activity}>{longDate(activity, i18n?.language)}</time>
          </dd>
        </div>
        <div>
          <dt className="font-bold">
            {isMember
              ? t('pages.groupDetail.about.visibilityMember', 'Who can see what')
              : t('pages.groupDetail.about.visibility', 'What joining shows')}
          </dt>
          <dd className="text-muted-foreground">
            {isPrivate
              ? t(
                  'pages.groupDetail.about.privateVisibility',
                  'Only the organisers can see who is a member. Posts, meetups and chat are for members.',
                )
              : t(
                  'pages.groupDetail.about.publicVisibility',
                  'Anyone can see that you are a member. Posts and chat are for members.',
                )}
          </dd>
        </div>
      </dl>
      <div>
        <h3 className="text-sm font-bold">{t('pages.groupDetail.about.rules', 'Group rules')}</h3>
        {trimmedRules ? (
          <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{trimmedRules}</p>
        ) : canManage ? (
          // Organisers cannot edit a group after creating it (community_groups
          // has no UPDATE policy), so the setup task routes to the team.
          <p className="mt-1 text-sm text-muted-foreground">
            {t(
              'pages.groupDetail.about.noRulesOrganiser',
              'No rules yet. Rules tell people what to expect before they join.',
            )}{' '}
            <LocalizedLink to="/contact" className="font-semibold text-foreground">
              {t('pages.groupDetail.about.addRules', 'Ask the team to add rules')}
            </LocalizedLink>
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            {t('pages.groupDetail.about.noRules', 'This group has not set any rules.')}
          </p>
        )}
      </div>
    </>
  );

  if (isMember) {
    return (
      <details className="max-w-reading rounded-container bg-muted/55 px-4 py-2 sm:px-6">
        <summary className="cursor-pointer py-2.5 text-sm font-bold">
          {t('pages.groupDetail.about.memberTitle', 'Rules and privacy')}
        </summary>
        <div className="grid gap-4 pb-4">{body}</div>
      </details>
    );
  }

  return (
    <section
      aria-labelledby="group-about"
      className="grid max-w-reading gap-4 rounded-container bg-muted/55 p-4 sm:p-6"
    >
      <h2 id="group-about" className="font-sans text-title font-bold">
        {t('pages.groupDetail.about.title', 'Before you join')}
      </h2>
      {body}
    </section>
  );
}
