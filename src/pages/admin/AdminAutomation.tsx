/**
 * Automation — one area for everything that runs on its own.
 *
 *   /admin/automation            Overview: the live process map
 *   /admin/automation/list       Automations: what runs, in plain language
 *   /admin/automation/sources    Sources: where content comes from
 *   /admin/automation/pipelines  Pipelines: the expert builder and run monitor
 *
 * This replaced four separate menu items (Automations, Process map, Data
 * sources, Pipelines & imports) that listed the same things in different
 * places. The old URLs redirect here with their query string intact
 * (`RedirectWithSearch`), so existing deep links keep working.
 *
 * Sections are path segments, not `?tab=`, because the Pipelines section owns
 * its own `?tab=`/`?sub=` parameters.
 */
import { lazy, Suspense, useEffect } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { AdminTextSkeleton } from '@/components/admin/primitives/AdminLoading';
import { useAdminRoles } from '@/hooks/useAdminRoles';
import { useRegisterAdminCommandAction } from '@/components/admin/command-palette/useAdminCommandActions';
import { cn } from '@/lib/utils';

const ProcessMap = lazy(() => import('./ProcessMap'));
const AutomationList = lazy(() => import('@/components/admin/automation/AutomationList'));
const AdminDataSources = lazy(() => import('./AdminDataSources'));
const PipelinesSection = lazy(() => import('@/components/admin/pipeline-builder/UnifiedDataOps'));

type Section = 'overview' | 'list' | 'sources' | 'pipelines';

const SECTIONS: { id: Section; path: string; label: string; hint: string; adminOnly?: boolean }[] =
  [
    {
      id: 'overview',
      path: '/admin/automation',
      label: 'Overview',
      hint: 'How it all fits together',
    },
    {
      id: 'list',
      path: '/admin/automation/list',
      label: 'Automations',
      hint: 'Everything that runs on its own',
    },
    {
      id: 'sources',
      path: '/admin/automation/sources',
      label: 'Sources',
      hint: 'Where content comes from',
      adminOnly: true,
    },
    {
      id: 'pipelines',
      path: '/admin/automation/pipelines',
      label: 'Pipelines',
      hint: 'Expert tools',
      adminOnly: true,
    },
  ];

export default function AdminAutomation({ section }: { section: Section }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAdmin, loading: rolesLoading } = useAdminRoles();

  useEffect(() => {
    document.title = 'Automation · Admin · Queer Guide';
  }, []);

  useRegisterAdminCommandAction({
    id: 'automation.view',
    label: 'Go to Automation',
    keywords: 'rules automation cron pipelines sources process map',
    perform: () => navigate('/admin/automation'),
  });

  // Old links point at /admin/automation?automation=<slug>: open it in the list.
  const params = new URLSearchParams(location.search);
  if (section === 'overview' && params.has('automation')) {
    return (
      <Navigate to={{ pathname: '/admin/automation/list', search: location.search }} replace />
    );
  }

  const visible = SECTIONS.filter((s) => !s.adminOnly || isAdmin);
  const current = SECTIONS.find((s) => s.id === section)!;

  return (
    <div className="flex flex-col gap-2">
      <AdminArchetypeHeader title="Automation" />
      <nav aria-label="Automation sections" className="-mt-2 mb-2 border-b border-border">
        <ul className="m-0 flex list-none flex-wrap gap-6 p-0">
          {visible.map((s) => {
            const active = s.id === section;
            return (
              <li key={s.id}>
                <Link
                  to={s.path}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    '-mb-px inline-flex flex-col border-b-2 pb-2 no-underline',
                    active
                      ? 'border-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span className="text-15 font-bold">{s.label}</span>
                  <span className="text-2xs">{s.hint}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {current.adminOnly && rolesLoading ? (
        <AdminTextSkeleton lines={3} />
      ) : current.adminOnly && !isAdmin ? (
        <p role="alert" className="m-0 rounded-container bg-muted p-4 text-13">
          This section is only available to administrators.
        </p>
      ) : (
        <Suspense fallback={<AdminTextSkeleton lines={3} />}>
          {section === 'overview' && <ProcessMap embedded />}
          {section === 'list' && <AutomationList />}
          {section === 'sources' && <AdminDataSources embedded />}
          {section === 'pipelines' && <PipelinesSection />}
        </Suspense>
      )}
    </div>
  );
}
