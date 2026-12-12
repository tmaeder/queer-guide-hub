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
export const MARKETING_TOOL_GROUPS: Array<{ title: string; tools: Tool[] }> = [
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
