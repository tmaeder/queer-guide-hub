import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '../knowledgeCategoryPhotos';
import { KNOWLEDGE_PHOTOS_BY_SECTION } from '../knowledgeEditorial';
import { ARTICLE_PHOTOS, OBSERVANCE_PHOTOS } from '../knowledgeArticlePhotos';
import { KNOWLEDGE_TOPIC_MEDIA } from '../knowledgeTopicMedia';

const pendingRights = [
  'ableism',
  'accountability',
  'bodyguard',
  'clothing',
  'coven',
  'gender-neutral',
  'gender-studies',
  'menopause',
  'mental-illness',
  'motivation',
  'rainbow-washing',
  'stigma',
  'violence-prevention',
  'intersex',
  'intersex-awareness-day',
  'bipoc',
  'chemsex',
  'doxxing',
  'gender',
  'gender-euphoria',
  'gender-fluid',
  'gender-identity',
  'humor',
  'inclusion',
  'leadership',
  'non-binary',
  'safe-space',
  'safe-word',
  'safety-planning',
  'sapphic',
  'sexual-orientation',
  'violence',
] as const;

const approvedAdditions = {
  exclusive: '027c8fda5d9dbce032ae14fa9911056b540c51bf550e6ad06a94997ae2d36b80',
  romantic: '19124e33215d0fc895dbc8005f9d2ae2689c0432da304637375a278036d738ff',
  soulmate: '5f9d6bd8edd95ac0be21c910a3f2fe9bff5b3514b5eaa3a8f43026ae5f2cd3fc',
  'assisted-reproduction': '71a9c24240f8c2f0309f3121e0877c797733eaaebe8800692028e2c9babdaf7f',
  hyperfocus: 'e48b80a689a5e8edbcb824cebfb5cfdb5330a5b786501866a4ef26bb898aa73b',
  jealousy: 'ef0a1c4d59349cc35e70c1c247ea7033ada310894b87dd0c437f94cf7a63d8de',
  'restorative-justice': 'd7dc766821446ac3661db72de1b332475eb85cff12371142674dda1f9385a338',
  'shiny-clothing': 'bcd870239583a99595aed56de2dd346a6c265e212c0de79e9e5b5dab8ae84acb',
  'supportive-therapy': '65dc13f71ef4a051c66b3b404d76f32a02cbad94489180d52602e57562b253a3',
  'widow-er': 'f704211256bbf10b8a395b998b8d18302320dd83a3e492de238b38bdb9a18f7d',
  metrosexual: '65c0e1e77e261d7fd985f18210d83cc89302280da667fd770000f337b9534b41',
  'crushing-on': '7ff1aba2993811a966f192e4c9f1bfb98ae327f9a54bbd851a7587b2c3dd1b3f',
  'fertility-counseling': 'f002e8ad31df5fc054fa8e6121aa5db175650cdfa3eae255121c7c02e247ba93',
  'queer-coding': 'f24d232da0e06c305a60ea7e980cb860f6b1b28f69484135f54b9277bd96e453',
  'kegel-exercises': 'fc48921b1dce48ec9bd2ef35e4dac61bdd13228ecfb81729f682a4525208f249',
  'queer-for-queer-q4q': 'd345c616587e5c3377f36615e18fb03be66bcd44864277bd404f658b555b4c2f',
  t4t: '99070e77a142666ad52a809ba24cc91afd9319572c315b4bf7d835c65577080f',
  'vulval-self-exam': '10b3d62878f41f9c9a873e26bbfd92fd9bddb13706d867faca550684ac4cfa62',
  'mental-health-stigma': '5ca0726469b8e8b431a0d139e08c5269f14f16e6765fa01090c5dde2cc4fecb8',
  'lgbt-linguistics': '5e5f2170d9c91ce8a056396496d5ac21eb0c703443c7bd97cf1706810432d320',
  'sexual-fluidity': '79d91325b386dc834277a2e9c0a5553831926d1a299cb75d49c3f6cb55596f9e',
  alliteration: '2c45d1ddfe9277203982d35cf12df1cc8250a054c0c65e5612f823a462cf569b',
  bonded: '192618d4a0216743dfd5f0336b2610570f089a4e33a8df460732b0bbe7a0e164',
  'ethical-non-monogamy': '899a402ec7dad854446fb5e6aebb1f6bfee8ebaffa4d1596f818b8f49c9ac812',
  triad: '0c4fdcc84f6020449c2e780cd3b6097691696453f3b8d5ea2a05b3ccc044ee39',
  'compton-s-cafeteria-riot': 'ef2d0c5b34e22e7512837ca4f0b4cd468bb4630e2ef8f06ae22d1c516885e703',
  'mattachine-society': '2b68a15559e3283ea749f3540cb7fe34bf13f8f5a2c15d03eaa250dedfc7fedf',
  'yogyakarta-principles': '873410c56e7725d2d4ecfee7f96740a043a185b8457bbf5b03b30ec8f60b4985',
  'international-criminal-court':
    'bf8ec1b22eb28af9190eaff4bed991d93d890087d29997ecafbf0c7a9db7b5c0',
  'benign-prostatic-hyperplasia':
    'aae57617ae507c7e5c9ad6e17f05747acbc10bbd8c792b46fc0a9b78d5561652',
  cervix: '3c90b85ded789cfde44d2685e48f8c5853ee8c6fafb694b54a407861a0dc2f10',
  fibroids: '4fa179f6d015389228f229e8922f5b5b301534e0ebe9d6ce22581fa2fc7012b2',
  'prostate-gland': 'f52ed5019caf3d3557e40175a90421a8a45dcfb1a5330030d9e8105a0cceffc5',
  ovary: '76630cf15a34ffe312f409e6a89a76d3f9563077c471f41d0b46a2224e00d6a7',
  rectum: '2cde88a4ce4868234a978f09c4231caf545f1ea781cfe688a13a9a6827990fdc',
  urethra: 'a400825144b6ef3b1fff5b60c4d76623b6962e2a142e608cac18e7c2a4ec34d2',
  vagina: 'f0d0b61de7f89ff63967617ccfb9c1e053708316621ac949141b8e5f2a295337',
  vasectomy: '8b6eed79cb6f913b875ec249a638e172d61233a508545de3223b6f0da255e2c1',
  femminiello: '88926d7bbddc55eaefa39d5b90defea1c8bacd38efd1dfbc5dd1de7138d58e1b',
};

describe('Knowledge article photos', () => {
  it('keeps unverified assets out of the public cover registry and candidate tree', () => {
    for (const slug of pendingRights) {
      expect(ARTICLE_PHOTOS[slug], slug).toBeUndefined();
      expect(OBSERVANCE_PHOTOS[slug], slug).toBeUndefined();
      expect(KNOWLEDGE_TOPIC_MEDIA[slug], slug).toBeUndefined();
      expect(existsSync(`public/images/knowledge/articles/${slug}.webp`), slug).toBe(false);
    }
    expect(Object.keys(ARTICLE_PHOTOS).length + Object.keys(OBSERVANCE_PHOTOS).length).toBe(
      25 + Object.keys(approvedAdditions).length,
    );
  });
  it('serves the exact approved WebP for each additional article', () => {
    for (const [slug, digest] of Object.entries(approvedAdditions)) {
      expect(ARTICLE_PHOTOS[slug]?.file).toBe('articles/' + slug);
      const bytes = readFileSync(`public/images/knowledge/articles/${slug}.webp`);
      expect(createHash('sha256').update(bytes).digest('hex'), slug).toBe(digest);
    }
  });
  it('keeps each cover distinct from other articles and section headers', () => {
    const sections = [
      ...Object.values(KNOWLEDGE_CATEGORY_PHOTOS),
      ...Object.values(KNOWLEDGE_PHOTOS_BY_SECTION),
    ];
    const sources = new Set([
      ...sections.map((p) => p.source),
      ...Object.values(KNOWLEDGE_TOPIC_MEDIA).map((p) => p.source),
    ]);
    const files = new Set(sections.map((p) => p.file));
    for (const photo of [...Object.values(ARTICLE_PHOTOS), ...Object.values(OBSERVANCE_PHOTOS)]) {
      expect(photo).toBeDefined();
      if (!photo) continue;
      expect(photo.alt).toBeTruthy();
      expect(photo.credit.trim()).toBeTruthy();
      expect(photo.credit.endsWith(' · WebP rendition')).toBe(true);
      // This is a source/credit shape check, not proof of per-item rights.
      const source = new URL(photo.source);
      expect(source.protocol).toBe('https:');
      expect(source.username || source.password || source.port).toBe('');
      if (source.hostname === 'www.pexels.com') {
        expect(source.pathname).toMatch(/^\/photo\/(?:[^/]+-)?\d+\/$/);
        expect(photo.credit).toContain('Pexels');
      } else if (source.hostname === 'unsplash.com') {
        expect(source.pathname).toMatch(/^\/photos\/[A-Za-z0-9_-]+$/);
        expect(photo.credit).toContain('Unsplash');
      } else {
        expect(['commons.wikimedia.org', 'www.flickr.com']).toContain(source.hostname);
        expect(photo.license).toBeTruthy();
        if (photo.license === 'CC0') {
          expect(photo.licenseUrl).toBe('https://creativecommons.org/publicdomain/zero/1.0/');
        } else {
          expect(photo.licenseUrl).toMatch(
            /^https:\/\/creativecommons\.org\/(?:licenses\/|publicdomain\/mark\/)/,
          );
        }
      }
      expect(sources.has(photo.source), photo.source).toBe(false);
      expect(files.has(photo.file), photo.file).toBe(false);
      expect(existsSync(`public/images/knowledge/${photo.file}.webp`), photo.file).toBe(true);
      sources.add(photo.source);
      files.add(photo.file);
    }
  });
  it('covers every currently approved awareness day and month', () => {
    for (const slug of [
      'bi-visibility-day',
      'coming-out-day',
      'idahobit',
      'lesbian-visibility-day',
      'lgbt-history-month',
      'pride-month',
      'spirit-day',
      'stonewall-anniversary',
      'transgender-day-of-remembrance',
      'transgender-day-of-visibility',
      'world-aids-day',
      'zero-discrimination-day',
    ]) {
      expect(OBSERVANCE_PHOTOS[slug], slug).toBeDefined();
    }
  });
  it('keeps mismatched images off sensitive terms', () => {
    for (const slug of [
      'sti-guide',
      'strap-on',
      'shibari',
      'harness',
      'sexual-response-cycle',
      'masturbation',
    ]) {
      expect(KNOWLEDGE_TOPIC_MEDIA[slug], slug).toBeUndefined();
      expect(ARTICLE_PHOTOS[slug], slug).toBeUndefined();
    }
  });
});
