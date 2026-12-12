import { Link } from 'react-router';
import { AdminArchetypeHeader } from '@/components/admin/frames/AdminArchetypeHeader';
import {
  BarChart3,
  Handshake,
  Link2,
  MousePointerClick,
  QrCode,
  Search,
  Send,
  StickyNote,
} from '@/components/icons';
import type { LucideIcon } from '@/components/icons';

interface Tool {
  label: string;
  description: string;
  to: string;
  icon: LucideIcon;
}

// Every tool already lives on its own page; this is the one place that lists
// them together. Redirects-page tools open through its ?open= parameter.
const GROUPS: Array<{ title: string; tools: Tool[] }> = [
  {
    title: 'Print & QR',
    tools: [
      {
        label: 'Print flyers',
        description: 'Flyer with a tracked QR code, one link per city or spot.',
        to: '/admin/content/redirects?open=flyer',
        icon: StickyNote,
      },
      {
        label: 'QR codes',
        description: 'Style, brand and export QR codes for any short link.',
        to: '/admin/content/redirects',
        icon: QrCode,
      },
    ],
  },
  {
    title: 'Links & tracking',
    tools: [
      {
        label: 'Tracked link',
        description: 'Short link with campaign tags (UTM) for posts, ads and partners.',
        to: '/admin/content/redirects?open=link',
        icon: Link2,
      },
      {
        label: 'Link analytics',
        description: 'Clicks and scans per link, by day, country and source.',
        to: '/admin/content/redirects?open=analytics',
        icon: MousePointerClick,
      },
    ],
  },
  {
    title: 'Channels',
    tools: [
      {
        label: 'Email',
        description: 'Newsletters, campaigns, journeys and A/B tests.',
        to: '/admin/email',
        icon: Send,
      },
      {
        label: 'Affiliate',
        description: 'Partner programmes, revenue and link health.',
        to: '/admin/affiliate',
        icon: Handshake,
      },
    ],
  },
  {
    title: 'Reach',
    tools: [
      {
        label: 'SEO & sharing',
        description: 'Default page titles, descriptions and share images.',
        to: '/admin/design?tab=seo',
        icon: Search,
      },
      {
        label: 'Site analytics',
        description: 'Visitors, growth and page speed.',
        to: '/admin/analytics',
        icon: BarChart3,
      },
    ],
  },
];

export default function AdminMarketing() {
  return (
    <div className="min-w-0">
      <AdminArchetypeHeader title="Marketing" />
      <div className="space-y-8">
        {GROUPS.map((group, index) => (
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
