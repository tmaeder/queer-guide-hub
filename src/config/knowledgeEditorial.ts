import type { KnowledgeSectionId } from './knowledgeSections';

export type EditorialKnowledgeSection = 'identity' | 'culture' | 'rights' | 'safety';
interface ReadingLink {
  to: string;
  title: string;
  description: string;
}
export interface EditorialPhoto {
  file: string;
  alt: string;
  credit: string;
  source: string;
  position?: string;
  portrait?: boolean;
  license?: string;
  licenseUrl?: string;
}
interface EditorialSection {
  introduction: string;
  hero: EditorialPhoto;
  startTitle: string;
  startDescription: string;
  feature: ReadingLink & { photo: EditorialPhoto };
  reads: ReadingLink[];
  groups: { slug: string; title: string; description: string; links: ReadingLink[] }[];
}
export const KNOWLEDGE_EDITORIAL: Record<EditorialKnowledgeSection, EditorialSection> = {
  identity: {
    introduction: 'Words for who you are. Room to work it out.',
    hero: {
      file: 'identity',
      alt: 'Three people spending time together outdoors, one with pink hair',
      credit: 'cottonbro studio · Pexels',
      source: 'https://www.pexels.com/photo/5924095/',
    },
    startTitle: 'Start with what feels familiar',
    startDescription:
      'Explore a word, understand a distinction, or take your time finding language that fits.',
    feature: {
      to: '/tags/coming-out',
      title: 'Coming out, on your terms',
      description:
        'Who to tell, what to share and why there is no deadline. Privacy and safety are part of the conversation.',
      photo: {
        file: 'identity-community',
        alt: 'A group sitting together in a room with bookshelves',
        credit: 'cottonbro studio · Pexels',
        source: 'https://www.pexels.com/photo/6214729/',
      },
    },
    reads: [
      {
        to: '/tags/queer',
        title: 'What does queer mean?',
        description: 'A reclaimed word, an umbrella term and a personal choice.',
      },
      {
        to: '/tags/non-binary',
        title: 'Beyond the gender binary',
        description: 'Identity, expression and why there is no single way to look.',
      },
      {
        to: '/tags/asexuality',
        title: 'Attraction is not one thing',
        description: 'Asexuality, desire and different kinds of connection.',
      },
    ],
    groups: [
      {
        slug: 'sexual-orientation',
        title: 'Orientation & attraction',
        description: 'Language for attraction, romance and connection.',
        links: [
          { to: '/tags/gay', title: 'Gay', description: '' },
          { to: '/tags/lesbian', title: 'Lesbian', description: '' },
          { to: '/tags/pansexuality', title: 'Pansexuality', description: '' },
          { to: '/tags/aromantic', title: 'Aromantic', description: '' },
        ],
      },
      {
        slug: 'gender-identity',
        title: 'Gender & expression',
        description: 'How you understand yourself and move through the world.',
        links: [
          { to: '/tags/transgender', title: 'Transgender', description: '' },
          { to: '/tags/pronouns', title: 'Pronouns', description: '' },
          { to: '/tags/gender-euphoria', title: 'Gender euphoria', description: '' },
        ],
      },
      {
        slug: 'intersex-bodies',
        title: 'Bodies & self-description',
        description: 'Make space for different bodies and individual experiences.',
        links: [
          { to: '/tags/intersex', title: 'Intersex', description: '' },
          { to: '/tags/queer', title: 'Queer', description: '' },
          { to: '/tags/coming-out', title: 'Coming out', description: '' },
        ],
      },
    ],
  },
  culture: {
    introduction: 'The art, language and spaces we make together.',
    hero: {
      file: 'culture',
      alt: 'A performer with a pink wig under pink stage lighting',
      credit: 'cottonbro studio · Pexels',
      source: 'https://www.pexels.com/photo/4723715/',
    },
    startTitle: 'Get to know the scene',
    startDescription:
      'Go beyond the reference. Meet the communities, creative work and histories behind it.',
    feature: {
      to: '/tags/drag',
      title: 'Drag is an art of possibility',
      description:
        'Character, performance and gender expression—and the difference between the stage and someone’s identity.',
      photo: {
        file: 'culture-backstage',
        alt: 'A performer preparing at a dressing-room mirror',
        credit: 'Kamaji Ogino · Pexels',
        source: 'https://www.pexels.com/photo/5067455/',
      },
    },
    reads: [
      {
        to: '/tags/ballroom-culture',
        title: 'Inside ballroom culture',
        description:
          'Houses, balls, voguing and chosen family. Start with the people who built it.',
      },
      {
        to: '/personalities',
        title: 'People behind the culture',
        description: 'Explore artists, activists, performers and other personalities.',
      },
      {
        to: '/history',
        title: 'Know what came before',
        description: 'Movements and moments that connect culture with collective memory.',
      },
    ],
    groups: [
      {
        slug: 'subcultures',
        title: 'Scenes & performance',
        description: 'Creative communities and the spaces they build.',
        links: [
          { to: '/tags/ballroom-culture', title: 'Ballroom culture', description: '' },
          { to: '/tags/drag', title: 'Drag', description: '' },
          { to: '/events', title: 'Find an event', description: '' },
        ],
      },
      {
        slug: 'art-literature-zines',
        title: 'Arts & ideas',
        description: 'Discover creative work and the people making it.',
        links: [
          { to: '/tags/c/art-literature-zines', title: 'Arts & literature', description: '' },
          { to: '/tags/c/media-film-music', title: 'Film, media & music', description: '' },
          { to: '/personalities', title: 'Personalities', description: '' },
        ],
      },
      {
        slug: 'slang-terminology',
        title: 'Language & belonging',
        description: 'Words, symbols and shared points of reference.',
        links: [
          { to: '/tags/c/slang-terminology', title: 'Slang & language', description: '' },
          { to: '/tags/c/symbols-flags', title: 'Symbols & flags', description: '' },
          { to: '/organizations', title: 'Community organizations', description: '' },
        ],
      },
    ],
  },
  rights: {
    introduction: 'Understand your rights. Know the local context.',
    hero: {
      file: 'rights',
      portrait: true,
      alt: 'A crowd marching with rainbow and trans flags and a hand-painted sign',
      credit: 'Azahel Calzada de la Luz · Pexels',
      source: 'https://www.pexels.com/photo/35660125/',
      position: '50% 35%',
    },
    startTitle: 'Begin with the question you have',
    startDescription:
      'Country context, family recognition and protection. Rules change across borders and circumstances.',
    feature: {
      to: '/tags/rights-by-country',
      title: 'A country-by-country view',
      description:
        'Explore the country rights index, then check the underlying sources and the details relevant to your situation.',
      photo: {
        file: 'rights-community',
        portrait: true,
        alt: 'Friends smiling together outside',
        credit: 'Kampus Production · Pexels',
        source: 'https://www.pexels.com/photo/8777870/',
        position: '50% 30%',
      },
    },
    reads: [
      {
        to: '/tags/right-to-marriage-equality',
        title: 'Marriage equality, explained',
        description:
          'Civil marriage, recognition and why a certificate does not answer every legal question.',
      },
      {
        to: '/tags/news-discrimination',
        title: 'When treatment is unequal',
        description: 'Recognise discrimination and understand options for local advice.',
      },
      {
        to: '/tags/refugee-rights',
        title: 'Protection across borders',
        description: 'Refugee rights, asylum and finding reliable support.',
      },
    ],
    groups: [
      {
        slug: 'legal-rights',
        title: 'Law & equal treatment',
        description: 'Understand the concepts, then check the relevant jurisdiction.',
        links: [
          { to: '/tags/news-discrimination', title: 'Discrimination', description: '' },
          { to: '/tags/right-to-marriage-equality', title: 'Marriage equality', description: '' },
          { to: '/tags/rights-by-country/trans', title: 'Trans rights & safety', description: '' },
        ],
      },
      {
        slug: 'family-chosen-family',
        title: 'Family & parenthood',
        description: 'Different routes to family, with individual legal questions.',
        links: [
          { to: '/tags/adoption', title: 'Adoption', description: '' },
          { to: '/tags/surrogacy', title: 'Surrogacy', description: '' },
          { to: '/tags/same-sex-marriage', title: 'Same-sex marriage', description: '' },
        ],
      },
      {
        slug: 'workplace-education-policy',
        title: 'Protection & participation',
        description: 'Daily life, institutions and the right to seek safety.',
        links: [
          { to: '/tags/asylum-seeker', title: 'Seeking asylum', description: '' },
          { to: '/tags/refugee-rights', title: 'Refugee rights', description: '' },
          {
            to: '/tags/c/workplace-education-policy',
            title: 'Work, school & institutions',
            description: '',
          },
        ],
      },
    ],
  },
  safety: {
    introduction: 'Clear boundaries. Practical steps. Support that fits.',
    hero: {
      file: 'safety',
      alt: 'Two people sitting close together and holding hands',
      credit: 'Karola G · Pexels',
      source: 'https://www.pexels.com/photo/8903560/',
    },
    startTitle: 'Find your next step',
    startDescription:
      'Start with a question about consent, privacy or support. You choose how much to explore.',
    feature: {
      to: '/tags/safety-planning',
      title: 'A plan built around your life',
      description:
        'Safety planning is personal. Consider trusted contacts, practical needs and digital privacy at your own pace.',
      photo: {
        file: 'safety-company',
        portrait: true,
        position: '50% 12%',
        alt: 'Two people relaxing together on a couch',
        credit: 'Cristian Rojas · Pexels',
        source: 'https://www.pexels.com/photo/8880185/',
      },
    },
    reads: [
      {
        to: '/tags/consent',
        title: 'Consent stays changeable',
        description:
          'Freely given, specific and ongoing. A relationship is never automatic permission.',
      },
      {
        to: '/tags/privacy-protection',
        title: 'Keep private things private',
        description:
          'Accounts, devices, location sharing and changes that may need careful planning.',
      },
      {
        to: '/help',
        title: 'Find help & support',
        description: 'Look for support options when you need someone alongside you.',
      },
    ],
    groups: [
      {
        slug: 'consent-negotiation',
        title: 'Consent & boundaries',
        description: 'Practical language for choices, limits and care.',
        links: [
          { to: '/tags/sexual-boundaries', title: 'Sexual boundaries', description: '' },
          { to: '/tags/negotiation', title: 'Negotiation', description: '' },
          { to: '/tags/safe-word', title: 'Safewords', description: '' },
          { to: '/tags/aftercare', title: 'Aftercare', description: '' },
        ],
      },
      {
        slug: 'physical-digital-safety',
        title: 'Digital & everyday safety',
        description: 'Understand exposure and make a plan for your circumstances.',
        links: [
          { to: '/tags/doxxing', title: 'Doxxing', description: '' },
          { to: '/tags/privacy-protection', title: 'Privacy protection', description: '' },
          { to: '/tags/safety-planning', title: 'Safety planning', description: '' },
        ],
      },
      {
        slug: 'violence-hate',
        title: 'Recognise harm, find support',
        description: 'Clear explanations without blame or pressure.',
        links: [
          { to: '/tags/intimate-partner-violence', title: 'Partner violence', description: '' },
          { to: '/tags/sexual-assault', title: 'Sexual assault', description: '' },
          { to: '/tags/hate-crimes', title: 'Hate crimes', description: '' },
          { to: '/organizations?role=support', title: 'Support organizations', description: '' },
        ],
      },
    ],
  },
};

export const KNOWLEDGE_SECTION_PHOTOS: Record<
  'sex-relationships' | 'health' | 'personalities' | 'history' | 'days',
  EditorialPhoto
> = {
  'sex-relationships': {
    file: 'relationships-intimacy',
    alt: 'Two adults embracing on a bed',
    credit: 'Ketut Subiyanto · Pexels',
    source: 'https://www.pexels.com/photo/4746693/',
  },
  health: {
    file: 'health',
    alt: 'Two people with backpacks sitting together in a green park',
    credit: 'Kamaji Ogino · Pexels',
    source: 'https://www.pexels.com/photo/5064599/',
  },
  personalities: {
    file: 'personalities',
    portrait: true,
    alt: 'A person seated in a wheelchair beside a chair and a potted plant',
    credit: 'Mateus Oliveira · Pexels',
    source: 'https://www.pexels.com/photo/32210500/',
  },
  history: {
    file: 'history',
    alt: 'A person carrying a rainbow flag at a contemporary public gathering',
    credit: 'Paco Zarate · Pexels',
    source: 'https://www.pexels.com/photo/12635802/',
  },
  days: {
    file: 'days',
    alt: 'People wearing glitter and bright clothing standing together at a gathering',
    credit: 'Yan Krukau · Pexels',
    source: 'https://www.pexels.com/photo/7312409/',
  },
};

export const KNOWLEDGE_PHOTOS_BY_SECTION: Record<KnowledgeSectionId, EditorialPhoto> = {
  ...KNOWLEDGE_SECTION_PHOTOS,
  places: {
    file: 'topics-community',
    alt: 'Friends spending time together outdoors with backpacks',
    credit: 'Kampus Production · Pexels',
    source: 'https://www.pexels.com/photo/8777872/',
  },
  identity: KNOWLEDGE_EDITORIAL.identity.hero,
  culture: KNOWLEDGE_EDITORIAL.culture.hero,
  rights: KNOWLEDGE_EDITORIAL.rights.hero,
  safety: KNOWLEDGE_EDITORIAL.safety.hero,
};

const TOPIC_PHOTOGRAPHS: Record<string, EditorialPhoto> = {
  'topics-conversation': {
    file: 'topics-conversation',
    alt: 'Two people sharing a drink at a counter',
    credit: 'Ketut Subiyanto · Pexels',
    source: 'https://www.pexels.com/photo/4758664/',
  },
  'topics-together': {
    file: 'topics-together',
    alt: 'Friends lying together on the grass in sunshine',
    credit: 'Kampus Production · Pexels',
    source: 'https://www.pexels.com/photo/8380083/',
  },
  'topics-connection': {
    file: 'topics-connection',
    alt: 'Two people embracing at home',
    credit: 'Kampus Production · Pexels',
    source: 'https://www.pexels.com/photo/6671197/',
  },
  'topics-expression': {
    file: 'topics-expression',
    alt: 'Two people smiling together with flowers',
    credit: 'Karola G · Pexels',
    source: 'https://www.pexels.com/photo/8903957/',
  },
  'topics-community': {
    file: 'topics-community',
    alt: 'Friends spending time together outdoors with backpacks',
    credit: 'Kampus Production · Pexels',
    source: 'https://www.pexels.com/photo/8777872/',
  },
  'topics-pride': {
    file: 'topics-pride',
    portrait: true,
    alt: 'A person holding a rainbow fan beside their face',
    credit: 'Bruno Dias · Pexels',
    source: 'https://www.pexels.com/photo/38166745/',
  },
};

const TOPIC_PHOTO_KEYS: Record<string, string> = {
  identity: 'topics-community',
  'sexual-orientation': 'topics-connection',
  'gender-identity': 'topics-expression',
  'intersex-bodies': 'topics-together',
  'questioning-labels': 'topics-conversation',
  'expression-presentation': 'topics-pride',
  'practices-play': 'topics-connection',
  'dating-connection': 'topics-expression',
  'relationship-structures': 'topics-conversation',
  'marriage-partnership': 'topics-expression',
  'family-chosen-family': 'topics-together',
  'kink-community': 'topics-community',
  'mental-health': 'topics-together',
  'trans-health': 'topics-expression',
  'physical-reproductive': 'topics-connection',
  'substances-harm-reduction': 'topics-conversation',
  'symbols-flags': 'topics-pride',
  'sports-recreation': 'topics-community',
  'religion-belief': 'topics-together',
  'figures-icons': 'topics-pride',
  'history-rights': 'topics-community',
  'legal-rights': 'topics-conversation',
  'consent-negotiation': 'topics-conversation',
  'safer-sex': 'topics-connection',
  'physical-digital-safety': 'topics-community',
  'support-services': 'topics-together',
};

export function knowledgeTopicPhoto(section: KnowledgeSectionId, category: string): EditorialPhoto {
  const key = Object.prototype.hasOwnProperty.call(TOPIC_PHOTO_KEYS, category)
    ? TOPIC_PHOTO_KEYS[category]
    : undefined;
  if (key) return TOPIC_PHOTOGRAPHS[key];
  if (category === 'drag-performance') return KNOWLEDGE_EDITORIAL.culture.feature.photo;
  if (
    ['art-literature-zines', 'theory-scholarship', 'workplace-education-policy'].includes(category)
  )
    return KNOWLEDGE_EDITORIAL.identity.feature.photo;
  return KNOWLEDGE_PHOTOS_BY_SECTION[section];
}
