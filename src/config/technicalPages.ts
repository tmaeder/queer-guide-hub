/**
 * The technical pages hub (/technical). One list, read by the page itself and
 * by the crawler body in functions/_lib/routeBody.ts, so the two cannot drift.
 *
 * `spa: true` entries are React routes (LocalizedLink). Everything else is
 * served outside the SPA — middleware pages (/docs, /pricing), Pages Functions
 * (/data/*, /sitemap.xml) or static files — and must be a full-page <a href>.
 */
export interface TechnicalLink {
  href: string;
  label: string;
  description: string;
  spa?: boolean;
  /** i18n key; defaults to one derived from href. Set it for external URLs. */
  key?: string;
}

export interface TechnicalGroup {
  id: string;
  title: string;
  links: TechnicalLink[];
}

export const TECHNICAL_GROUPS: TechnicalGroup[] = [
  {
    id: 'api',
    title: 'API and agents',
    links: [
      {
        href: '/docs',
        label: 'API and agent documentation',
        description: 'REST endpoints, Markdown negotiation and MCP access. No API key needed.',
      },
      {
        href: '/openapi.json',
        label: 'OpenAPI specification',
        description: 'OpenAPI 3.1 schema for the public read-only API.',
      },
      {
        href: '/api/v1/pages',
        label: 'Public pages API',
        description: 'JSON catalog of the introductory public pages.',
      },
      {
        href: '/llms.txt',
        label: 'llms.txt',
        description: 'Plain-text guide for language models and AI agents.',
      },
      {
        href: '/pricing',
        label: 'Pricing and access',
        description: 'What is free, what costs money, and what we pay vendors for.',
      },
    ],
  },
  {
    id: 'data',
    title: 'Open data',
    links: [
      {
        href: '/data/rights-by-country.json',
        label: 'Rights by country (JSON)',
        description: 'LGBTQ+ legal status for every country, machine-readable.',
      },
      {
        href: '/data/rights-by-country.csv',
        label: 'Rights by country (CSV)',
        description: 'The same dataset as a spreadsheet-ready CSV.',
      },
      {
        href: '/sitemap.xml',
        label: 'Sitemap',
        description: 'Index of every public page, split by content type.',
      },
    ],
  },
  {
    id: 'methods',
    title: 'Methods and sources',
    links: [
      {
        href: '/tags/rights-by-country/methodology',
        label: 'Equality score methodology',
        description: 'Every weight in the score, the tier cutoffs and the known limits.',
        spa: true,
      },
      {
        href: '/tags/rights-by-country/sources',
        label: 'Rights data sources',
        description: 'Where the legal data comes from and how often it is refreshed.',
        spa: true,
      },
    ],
  },
  {
    id: 'safety',
    title: 'Safety, security and privacy',
    links: [
      {
        href: '/privacy',
        label: 'Privacy policy',
        description: 'What we collect and why.',
        spa: true,
      },
      {
        href: '/cookies',
        label: 'Cookie policy',
        description: 'Which cookies the site sets, and why.',
        spa: true,
      },
      {
        href: '/settings/security',
        label: 'Security settings',
        description:
          'Passkeys, two-factor sign-in with recovery codes, signed-in sessions and the browsers that can read your messages.',
        spa: true,
      },
      {
        href: '/settings/privacy',
        label: 'Privacy settings',
        description:
          'Who sees your profile, discreet notifications, adult content and blocked members.',
        spa: true,
      },
      {
        href: '/settings/verification',
        label: 'Verification',
        description: 'Your authenticity level, what raises it and your verified linked accounts.',
        spa: true,
      },
      {
        href: 'https://github.com/tmaeder/queer-guide-hub/blob/main/docs/architecture/messaging-e2ee.md',
        key: 'messaging_e2ee',
        label: 'Messaging encryption design',
        description:
          'How the end-to-end encryption, signatures and report proofs work, and the threat model.',
      },
      {
        href: '/settings/data',
        label: 'Your data',
        description: 'Export everything we hold about you, or delete your account yourself.',
        spa: true,
      },
      {
        href: '/help',
        label: 'Crisis and support lines',
        description: 'LGBTQ+ helplines and crisis lines, country by country.',
        spa: true,
      },
    ],
  },
  {
    id: 'standards',
    title: 'Standards',
    links: [
      {
        href: '/accessibility',
        label: 'Accessibility statement',
        description: 'Our accessibility commitments and how to report a barrier.',
        spa: true,
      },
      {
        href: '/styleguide',
        label: 'Editorial styleguide',
        description: 'Voice rules and terminology, the same standard our pipelines use.',
        spa: true,
      },
      {
        href: '/brand',
        label: 'Brand guidelines',
        description: 'Colours, type, icons and how the system fits together.',
        spa: true,
      },
    ],
  },
  {
    id: 'tools',
    title: 'Tools',
    links: [
      {
        href: '/extension',
        label: 'Browser extension',
        description: 'Submit venues, events and news from any web page.',
        spa: true,
      },
      {
        href: '/app',
        label: 'Install the app',
        description: 'Add Queer Guide to your home screen.',
        spa: true,
      },
    ],
  },
];

/**
 * "Security in detail" on /technical: what the encryption and sign-in
 * protections actually do, and what they do not cover. Read by the page and by
 * the crawler body. Every line restates docs/architecture/messaging-e2ee.md or
 * shipped behaviour; keep the limits block, a list of strengths alone is a
 * claim nobody can check.
 */
export interface SecurityDetailBlock {
  id: string;
  title: string;
  items: string[];
}

export const SECURITY_DETAILS: SecurityDetailBlock[] = [
  {
    id: 'messaging',
    title: 'Messaging encryption',
    items: [
      'Direct, dating and group chats are end-to-end encrypted. Messages, captions, shared cards and photos are encrypted in your browser, and the server stores only ciphertext.',
      'Each browser has its own P-256 key, stored so that not even our own code can read it. Messages use AES-256-GCM, and every photo gets its own key.',
      'Every message is signed by the device that sent it, so no one in a group can write as someone else.',
      'Your contacts’ keys are remembered the first time you talk. If one changes, the chat says so, and you can compare a 60-digit security code or scan its QR code in person.',
      'Keys change whenever a member or a device leaves a chat. Signing out removes the browser and erases its key.',
      'Push notifications and emails never carry message text.',
      'Disappearing messages: 24 hours, 7 days or 90 days. The server sets the expiry and deletes expired messages for good. New dating chats start at 7 days.',
      'Reports use message franking: a cryptographic tag proves the sender wrote that exact text, so moderators can act on a report without reading the chat.',
    ],
  },
  {
    id: 'signin',
    title: 'Sign-in and accounts',
    items: [
      'Passkeys: sign in with your face, fingerprint or device PIN. You can remove a passkey and set up a new one.',
      'Two-factor codes from an authenticator app. Once you set it up, the server refuses every request from a session that has not entered the code, not only the sign-in screen.',
      'Recovery codes in case you lose your phone. Using one sends you an email.',
      'A list of where you are signed in, by device type and day, never by IP address. Sign out one session, or everywhere else at once.',
      'An email when a device you have not used in 90 days signs in. Sign-ins idle for 90 days end on their own.',
      'Discreet notifications: lock-screen alerts and emails say only “New notification”, from a neutral sender.',
    ],
  },
  {
    id: 'limits',
    title: 'What encryption does not cover',
    items: [
      'Who talks to whom and when, emoji reactions and read receipts are not encrypted.',
      'Like every web app, it depends on the code we serve. A malicious update could read messages in the browser.',
      'A compromised device can read everything its keys open. There is no per-message forward secrecy.',
      'Messages sent before encryption started stay unencrypted.',
    ],
  },
];
