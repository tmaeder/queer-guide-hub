import { LocalizedLink } from '@/components/routing/LocalizedLink';

interface Guide {
  title: string;
  rows: [string, string, string][];
  source: string;
  credit: string;
}
const timeline: Guide = {
  title: 'From Stonewall to Pride',
  rows: [
    [
      'June 1969',
      'People resist a police raid at the Stonewall Inn in New York.',
      'stonewall-riots',
    ],
    [
      'June 1970',
      'A march in New York marks the first anniversary of the uprising.',
      'pride-history',
    ],
    [
      'Today',
      'Local organisers shape their own mix of marches, festivals and community gatherings.',
      'pride-festival',
    ],
  ],
  credit: 'Library of Congress',
  source: 'https://www.loc.gov/lgbt-pride-month/about/',
};
const guides = new Map<string, Guide>([
  ['pride-history', timeline],
  ['stonewall-riots', timeline],
  ['pride-festival', timeline],
  [
    'sti-testing',
    {
      title: 'Questions for a testing service',
      rows: [
        ['Coverage', 'Which infections does this particular package cover?', 'sti'],
        ['Timing', 'When should I test, and might I need a follow-up?', 'window-period'],
        ['Privacy', 'How will I receive results and who can access them?', 'anonymous-testing'],
      ],
      credit: 'CDC',
      source: 'https://www.cdc.gov/sti/testing/index.html',
    },
  ],
  [
    'event-safety',
    {
      title: 'Who can help at an event?',
      rows: [
        [
          'Before arrival',
          'Ask the organiser about access, entry rules and photography.',
          'accessibility',
        ],
        [
          'At the venue',
          'Find out where to raise a concern and how to reach the support team.',
          'awareness-team',
        ],
        [
          'Leaving',
          'Check your route home and agree on a meeting point with friends.',
          'safety-planning',
        ],
      ],
      credit: 'Health and Safety Executive',
      source: 'https://www.hse.gov.uk/event-safety/managing-an-event.htm',
    },
  ],
  [
    'travel-safety',
    {
      title: 'Before you travel',
      rows: [
        [
          'Destination',
          'Check current local laws and how they affect your plans.',
          'rights-by-country',
        ],
        [
          'Documents',
          'Check which name and identity details your bookings require.',
          'gender-marker',
        ],
        ['Privacy', 'Decide who can see location updates and travel photos.', 'privacy-protection'],
      ],
      credit: 'UK Foreign, Commonwealth & Development Office',
      source:
        'https://www.gov.uk/guidance/lesbian-gay-bisexual-and-transgender-foreign-travel-advice',
    },
  ],
  [
    'lgbtq-fashion',
    {
      title: 'Reading a dress code',
      rows: [
        [
          'Material',
          'Leather can describe a material or a community. Ask which meaning applies.',
          'leather',
        ],
        [
          'Finish',
          'A glossy finish can appear on several different materials.',
          'lgbtq-fashion?term=shiny-clothing#term-shiny-clothing',
        ],
        [
          'Style',
          'What looks theatrical in one setting may be everyday dress in another.',
          'gender-expression',
        ],
      ],
      credit: 'Museum at FIT',
      source:
        'https://exhibitions.fitnyc.edu/exhibitions-timeline/a-queer-history-of-fashion-from-the-closet-to-the-catwalk/',
    },
  ],
]);
export function ArticleGuide({ slug }: { slug: string }) {
  const guide = guides.get(slug);
  if (!guide) return null;
  return (
    <figure lang="en" className="my-6 max-w-reading border-y border-border-hairline py-6">
      <figcaption className="mb-4 text-headline font-bold">{guide.title}</figcaption>
      <ol className="ml-2 border-l-2 border-foreground">
        {guide.rows.map(([label, body, to]) => (
          <li key={label} className="relative mb-4 pl-6">
            <span
              aria-hidden
              className="absolute -left-[7px] top-1.5 size-3 rounded-full bg-foreground"
            />
            {to === slug ? (
              <strong>{label}</strong>
            ) : (
              <LocalizedLink className="font-bold underline" to={'/tags/' + to}>
                {label}
              </LocalizedLink>
            )}
            <p>{body}</p>
          </li>
        ))}
      </ol>
      <a className="text-13 underline" href={guide.source}>
        {guide.credit}
      </a>
    </figure>
  );
}
