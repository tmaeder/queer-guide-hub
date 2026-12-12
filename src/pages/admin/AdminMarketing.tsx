import { Link } from 'react-router';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import { MARKETING_TOOL_GROUPS } from '@/config/adminMarketing';

export default function AdminMarketing() {
  return (
    <div className="min-w-0">
      <AdminArchetypeHeader title="Marketing" />
      <div className="space-y-8">
        {MARKETING_TOOL_GROUPS.map((group, index) => (
          <section key={group.title} aria-labelledby={`marketing-group-${index}`}>
            <h2
              id={`marketing-group-${index}`}
              className="mb-2 text-2xs font-semibold uppercase tracking-label text-muted-foreground"
            >
              {group.title}
            </h2>
            <ul className="grid gap-px overflow-hidden rounded-container bg-border sm:grid-cols-2">
              {group.tools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <li key={tool.label} className="flex">
                    <Link
                      to={tool.to}
                      className="flex min-h-20 w-full min-w-0 items-start gap-4 bg-card p-4 no-underline transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <Icon size={20} className="mt-0.5 shrink-0" aria-hidden />
                      <span className="min-w-0">
                        <span className="block font-semibold">{tool.label}</span>
                        <span className="block text-sm text-muted-foreground">
                          {tool.description}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
