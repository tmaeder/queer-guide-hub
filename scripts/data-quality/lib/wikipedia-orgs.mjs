// wikipedia-orgs.mjs — pure transforms for the Wikipedia LGBTQ advocacy import.
//
// Kept separate from import-wikipedia-lgbtq-orgs.mjs (which needs a Supabase
// token and writes to prod) so the decisions that matter — what is excluded,
// what "country" means, when a name match may auto-merge — are unit-testable
// without a database. See src/lib/__tests__/wikipediaOrgs.test.ts.
//
// Design: docs/plans/2026-09-08-lgbtq-advocacy-org-import-design.md

/**
 * Hand-read exclusions, reason per row.
 *
 * NOT derived from P31. 32 of the 421 entities carry no P31 claim at all —
 * `OutNebraska`, `Janus Society`, `Human Dignity Trust` among them, every one a
 * real organization. A P31 allowlist would drop them: absence of a class claim
 * is not evidence of not being an organization.
 *
 * Category membership is likewise not a filter. `Category:LGBTQ political
 * organizations` is not a safety-reviewed vocabulary — it contains a hacktivist
 * crew and a biography.
 */
export const EXCLUSIONS = new Map([
  // Not a single organization — Wikimedia list articles (P31 = Q13406463).
  ['List of LGBT political parties', 'list article, not an organization'],
  ['List of LGBTQ rights organisations in Belize', 'list article, not an organization'],
  ['List of advocacy groups in Canada', 'list article, not an organization'],
  ['List of LGBTQ rights organizations in the United States', 'list article, not an organization'],

  // Not organizations at all.
  ['Rick Zbur', 'P31 = human; a biography misfiled under Equality Federation'],
  ['Gay and Lesbian Kingdom of the Coral Sea Islands', 'P31 = micronation, a place not a body'],
  ['ILGA consultative status controversy', 'an event, not an organization'],
  ['PaykanArtCar', 'an art car'],

  // Time-boxed campaigns rather than standing organizations.
  ['Yes Equality campaign', 'P31 = election campaign; ended 2015, not a standing body'],
  ['OneLove', 'P31 = campaign, not a standing body'],

  // A decentralised movement, not a body with members, a country and a
  // lifespan. Named as excluded in the original design doc but missing from
  // this map, so the first production run imported it; the row was deleted and
  // the `no disqualifying P31 survives` test below now catches the whole class
  // rather than just the entries someone remembered to list.
  ['Black Lives Matter', 'P31 = social movement, not an organization'],

  // Out of scope for a queer travel/community directory.
  ['SiegedSec', 'P31 = criminal organization; a hacktivist crew, not an advocacy group'],

  // General political parties that entered the tree only via their LGBT wings.
  // The wings themselves are kept — they are real standing organizations.
  ['Green Party Korea', 'a general political party, not a queer organization'],
  ['Socialist Alternative (Russia)', 'a general political international, not a queer organization'],
  ['Russian Socialist Movement', 'a general political party, not a queer organization'],
]);

/**
 * US states, DC and UK constituent countries that the category pattern
 * `LGBTQ political advocacy groups in X` yields as if they were countries.
 *
 * This is the single largest source of noise in the corpus: of 82 category-vs-P17
 * country disagreements, 79 are this artifact. Resolving before comparing is what
 * lets the remaining 3 be real signals instead of being buried.
 */
const SUBNATIONAL = new Map([
  ...[
    'Alabama',
    'Alaska',
    'Arizona',
    'Arkansas',
    'California',
    'Colorado',
    'Connecticut',
    'Delaware',
    'Florida',
    'Georgia (U.S. state)',
    'Hawaii',
    'Idaho',
    'Illinois',
    'Indiana',
    'Iowa',
    'Kansas',
    'Kentucky',
    'Louisiana',
    'Maine',
    'Maryland',
    'Massachusetts',
    'Michigan',
    'Minnesota',
    'Mississippi',
    'Missouri',
    'Montana',
    'Nebraska',
    'Nevada',
    'New Hampshire',
    'New Jersey',
    'New Mexico',
    'New York (state)',
    'North Carolina',
    'North Dakota',
    'Ohio',
    'Oklahoma',
    'Oregon',
    'Pennsylvania',
    'Rhode Island',
    'South Carolina',
    'South Dakota',
    'Tennessee',
    'Texas',
    'Utah',
    'Vermont',
    'Virginia',
    'Washington (state)',
    'Washington, D.C.',
    'West Virginia',
    'Wisconsin',
    'Wyoming',
  ].map((s) => [s, 'United States']),
  ...['Scotland', 'Wales', 'England', 'Northern Ireland'].map((s) => [s, 'United Kingdom']),
]);

/** Category names carry the definite article; `countries.name` does not. */
const ARTICLE_FORMS = new Map([
  ['the United States', 'United States'],
  ['the United Kingdom', 'United Kingdom'],
  ['the Netherlands', 'Netherlands'],
  ['the Bahamas', 'Bahamas'],
  ['the Republic of Ireland', 'Ireland'],
  ['the Czech Republic', 'Czechia'],
  ['the Philippines', 'Philippines'],
]);

/**
 * A category-derived place name -> the country it belongs to.
 * Returns null for anything unrecognised rather than guessing.
 */
export function resolveCategoryCountry(raw) {
  if (!raw) return null;
  const name = raw.trim();
  if (SUBNATIONAL.has(name)) return SUBNATIONAL.get(name);
  if (ARTICLE_FORMS.has(name)) return ARTICLE_FORMS.get(name);
  // A leading article on a form not listed above.
  return name.replace(/^the\s+/i, '');
}

/**
 * Comparison key for two country names that may differ only in article or case.
 *
 * Wikipedia categories say "the Bahamas" and Wikidata's label is "The Bahamas";
 * comparing the raw strings reported `Rainbow Alliance of The Bahamas` as a
 * country conflict and would have refused a legitimate merge. The article is a
 * feature of the two sources' house style, never of the country.
 */
export function countryKey(value) {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^the\s+/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * The country a record should be filed under, plus whether the two available
 * signals contradict each other.
 *
 * Category path is primary and Wikidata P17 corroborates, because P17 is
 * demonstrably wrong on this corpus: `Parliamentary League for Considering LGBT
 * Issues` is a Japanese Diet caucus carrying P17 = United States. A disagreement
 * is therefore reported, never silently resolved in P17's favour.
 *
 * Multi-country records (the Scientific-Humanitarian Committee spans Austria,
 * Germany and the Netherlands) resolve to no single country rather than picking
 * one arbitrarily.
 */
function dedupeByCountryKey(values) {
  const seen = new Map();
  for (const v of values) if (!seen.has(countryKey(v))) seen.set(countryKey(v), v);
  return [...seen.values()];
}

export function decideCountry(record) {
  const fromCategory = dedupeByCountryKey(
    (record.categoryCountries ?? []).map(resolveCategoryCountry).filter(Boolean),
  );
  const fromP17 = dedupeByCountryKey(record.p17Labels ?? []);

  if (fromCategory.length > 1) {
    return { country: null, status: 'multi_country', category: fromCategory, p17: fromP17 };
  }
  const category = fromCategory[0] ?? null;

  if (!category) {
    // No category country. A single unambiguous P17 is acceptable on its own —
    // it is uncorroborated, which the status records so the caller can decide.
    if (fromP17.length === 1) {
      return { country: fromP17[0], status: 'p17_only', category: null, p17: fromP17 };
    }
    return { country: null, status: 'unresolved', category: null, p17: fromP17 };
  }

  if (fromP17.length === 0) {
    return { country: category, status: 'category_only', category, p17: [] };
  }
  if (fromP17.some((c) => countryKey(c) === countryKey(category))) {
    return { country: category, status: 'corroborated', category, p17: fromP17 };
  }
  // Real contradiction. Keep the category answer (it is the better signal here)
  // but mark it so the caller can refuse to auto-merge on it.
  return { country: category, status: 'conflict', category, p17: fromP17 };
}

/**
 * Defunct is the UNION of two barely-overlapping signals.
 *
 * Measured on this corpus: 28 records sit in a Defunct category, 25 carry a
 * Wikidata P576 dissolved date, and only 5 carry both — 48 in total. Reading
 * either signal alone marks roughly half the dead organizations as live.
 * `dissolved_at` is the date when there is one; `is_defunct` is the fact.
 */
export function decideLifespan(record) {
  const inDefunctCategory = (record.paths ?? []).some((p) => /Defunct/i.test(p));
  const dissolvedAt = wikidataDate(record.p576?.[0]);
  const foundedAt = wikidataDate(record.p571?.[0]);
  return {
    foundedAt,
    dissolvedAt,
    isDefunct: inDefunctCategory || Boolean(dissolvedAt),
    defunctSource:
      inDefunctCategory && dissolvedAt
        ? 'both'
        : inDefunctCategory
          ? 'category'
          : dissolvedAt
            ? 'p576'
            : null,
  };
}

/**
 * Wikidata time value -> ISO date, or null.
 *
 * `+1973-00-00T00:00:00Z` is a year-precision value: month and day are literal
 * zeros, not January 1st. Coercing it to `1973-01-01` invents a precision the
 * source does not have, so a zero month or day becomes 01 only for storage and
 * only the year is ever displayed (see lifespanYear in Organizations.tsx).
 * A value outside a plausible organizational range is rejected rather than
 * stored — Wikidata carries a few placeholder dates.
 */
export function wikidataDate(value) {
  if (typeof value !== 'string') return null;
  const m = value.match(/^([+-])(\d{4})-(\d{2})-(\d{2})T/);
  if (!m) return null;
  const [, sign, year, month, day] = m;
  if (sign === '-') return null; // BCE; not an organization we hold
  const y = Number(year);
  if (y < 1700 || y > new Date().getUTCFullYear() + 1) return null;
  const mm = month === '00' ? '01' : month;
  const dd = day === '00' ? '01' : day;
  return `${year}-${mm}-${dd}`;
}

/** Normalized key for name comparison: unaccented, alphanumerics only. */
export function nameKey(value) {
  return (
    (value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      // Any script's letters, not just a-z: stripping to ASCII turned every
      // Cyrillic name into "" and made them all "match" one another.
      .replace(/[^\p{L}\p{N}]/gu, '')
  );
}

/**
 * May a name-only match auto-merge into an existing organization?
 *
 * Country is the guard, and per `decideCountry` the country signal is itself
 * unreliable for a quarter of this corpus — so "no country" and "countries
 * disagree" both REFUSE rather than merge. A refused pair is printed for a human
 * instead of being written, because a wrong merge corrupts an existing row
 * (most of them ILGA-sourced) and this repo has been bitten by name-only
 * matching more than once.
 */
export function mayAutoMerge({ wikiCountry, wikiCountryStatus, dbCountry }) {
  if (!wikiCountry) return { ok: false, reason: 'no country resolved for the Wikipedia record' };
  if (!dbCountry) return { ok: false, reason: 'existing organization has no country' };
  if (wikiCountryStatus === 'conflict') {
    return { ok: false, reason: 'category and Wikidata disagree on the country' };
  }
  if (wikiCountryStatus === 'multi_country') {
    return { ok: false, reason: 'organization spans several countries' };
  }
  if (countryKey(wikiCountry) !== countryKey(dbCountry)) {
    return { ok: false, reason: `country mismatch: ${wikiCountry} vs ${dbCountry}` };
  }
  return { ok: true, reason: null };
}

/**
 * Collapse the crawl output into one record per entity.
 *
 * Keyed on QID, never on title: `categorymembers` returns redirect pages
 * carrying their own category tags, indistinguishable from articles without a
 * second lookup. 425 titles collapse to 421 entities — `Act Up-Paris` and
 * `ACT UP` are one organization, as are `Kentucky Fairness Alliance` and
 * `Fairness Campaign`. A title-keyed import creates four duplicate rows.
 *
 * The display name comes from the Wikidata label, which is the canonical form
 * and drops article disambiguators (`Stonewall (charity)` -> `Stonewall`).
 */
export function collapseRecords(records, extraExclusions = new Map()) {
  const byKey = new Map();
  for (const r of records) {
    if (EXCLUSIONS.has(r.title)) continue;
    if (extraExclusions.has(r.title) || extraExclusions.has(r.wikidataLabel)) continue;
    // The one record with no QID keeps its title as its key rather than being
    // dropped; it is a real organization (a Houston political club).
    const key = r.qid || `title:${r.title}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...r, titles: [r.title] });
      continue;
    }
    existing.titles.push(r.title);
    // Union the category evidence across the redirect and its target — the
    // redirect page often carries category tags the target does not.
    existing.paths = [...new Set([...existing.paths, ...r.paths])];
    existing.categoryCountries = [
      ...new Set([...existing.categoryCountries, ...r.categoryCountries]),
    ];
  }
  return [...byKey.values()].map((r) => ({
    ...r,
    // Without an English label, drop the article disambiguator from the title
    // (`Выход (организация)` -> `Выход`).
    name: r.wikidataLabel || r.title.replace(/ \([^)]*\)$/, ''),
  }));
}

// ---------------------------------------------------------------------------
// Full `Category:LGBTQ organizations` tree (crawl --all)
// ---------------------------------------------------------------------------

/**
 * Wikidata classes that are never an organization. On the full tree these are
 * the misfiled biographies, lists, events and works that category membership
 * alone lets through. Matched against P31 labels, exact.
 */
export const NON_ORG_P31 = new RegExp(
  '^(' +
    [
      'human',
      'character',
      'twins',
      'couple',
      'male duo',
      'female duo',
      'musical duo',
      'musical group',
      'group of humans',
      'Wikimedia list article',
      'Wikimedia category',
      'film festival',
      'LGBT film festival',
      'festival',
      'pride festival',
      'arts festival',
      'recurring event',
      'annual event',
      'event',
      'LGBTQ\\+ event',
      'pride event',
      'Pride parade',
      'convention',
      'annual conference',
      'rodeo',
      'campaign',
      'political campaign',
      'election campaign',
      'protest',
      'demonstration',
      'riot',
      'social movement',
      'subculture',
      'situation',
      'suicide',
      'structure fire',
      'micronation',
      'criminal organization',
      'award',
      'LGBT film award',
      'hall of fame',
      'sports hall of fame',
      'television series',
      'film',
      'album',
      'song',
      'single',
      'literary work',
      'book',
      'written work',
      'magazine',
      'periodical',
      'zine',
      'radio program',
      'art exhibition',
      'cable channel',
      'specialty channel',
      'public access television channel',
      'television station',
      'streaming service',
      'video on demand',
      'website',
      'LGBTQ website',
      'travel website',
      'telephone number',
      'bar',
      'gay bar',
      'lesbian bar',
      'nightclub',
      'LGBTQ nightclub',
      'sex club',
      'adult movie theater',
      'bed and breakfast',
      'restaurant',
      'vegetarian restaurant',
      'bookstore',
      'feminist bookstore',
      'LGBTQ\\+ bookshop',
      'art gallery',
      'venue',
      'building',
      'church building',
      'theatre building',
      'university building',
      'ranch',
      'neighborhood',
      'aspect in a geographic region',
      'concept',
    ].join('|') +
    ')$',
  'i',
);

/**
 * A class that makes a record an organization even when it also carries a
 * NON_ORG_P31 class: `Pride Northwest` is {organization, Pride parade}, `The
 * Monastery` is {LGBT community center, church building, gay bar}. The body
 * that runs the parade or the building is what the directory lists.
 */
export const ORG_P31 =
  /organi[sz]ation|association|community cent|collective|society|foundation|charit|choir|chorus|\bclub|team|union|federation|network|company|publish|press\b|archive|museum|library|institut|congregation|denomination|fraternity|sorority|support group|helpline|shelter|enterprise|business|troupe/i;

/** True when Wikidata classes the record as something that is never an org. */
export function isNonOrg(p31Labels) {
  const labels = p31Labels ?? [];
  return labels.some((l) => NON_ORG_P31.test(l)) && !labels.some((l) => ORG_P31.test(l));
}

/** Hand-read exclusions for the full tree that no P31 class catches. */
const reason = (why, names) => names.map((n) => [n, why]);
export const FULL_TREE_EXCLUSIONS = new Map([
  ...reason('a venue (bar, club, sex club), not an organization — venues table', [
    'Le Madame',
    'Black Banana',
    'Catacombs Nightclub Philadelphia',
    'Calypso Cabaret',
    'Blow Buddies',
    'Bijou Theater',
    'La Fistinière',
    'Butterflies',
    "Capriccio's",
    'KG Club',
  ]),
  ...reason('a general article about a kind of thing, not one organization', [
    'LGBT community center',
    'LGBT archive',
    'LGBT student center',
    'LGBT student movement',
    'Gender-Sexuality alliance',
    'libraries and the LGBT community',
    'LGBTQ synagogue',
    'Sexual orientation and the Australian Defence Force',
    'LGBTQ in Turkish media',
    'Liberal and progressive Islam in Europe',
    'Liberal and progressive Islam in North America',
    'liberalism and progressivism within Islam',
    'Subject-SUBJECT consciousness',
  ]),
  ...reason('a place, building or memorial, not a body', [
    'The Portal',
    'Pauli Murray Family Home',
    'Transgender Memorial Garden',
    'Weiming Tang',
  ]),
  ...reason('an event, award, competition or study, not a standing organization', [
    'International Mr. Leather',
    'Mr. Gay World Philippines',
    'Prix République du Glamour',
    'Publishing Professional Award',
    'Trans March',
    'European Network for the Investigation of Gender Incongruence',
  ]),
  ...reason('a performer act or media item, not an organization', [
    'Fay Slift and Fluffy Soufflé',
    'Glitter Hole',
    'House of Ladosha',
    'Pride Radio',
    'Gay and Lesbian Information Bureau',
  ]),
  ...reason('out of scope', [
    'Sacred Band of Thebes', // an ancient military unit
    'Street Orphans', // P31 = gang
    'Sex Addicts Anonymous',
    'Sex and Love Addicts Anonymous',
    'Sexual Recovery Anonymous', // not LGBTQ bodies
    'North Star', // LDS same-sex-attraction ministry promoting celibacy, not an affirming body
    'The Queer Insurrection and Liberation Army', // an armed unit in the Syrian war
  ]),
  ...reason('German tree: a general article about a kind of thing', ['Lederclub']),
  ...reason('French tree: an event, concept or place, not an organization', [
    "Conférence mondiale de l'ILGA",
    'sexual rights',
    '5th International AIDS Conference',
    'radical lesbianism',
    'Gilford School',
  ]),
  // A 1970s group advocating pederasty; out of scope for a safety-first platform.
  ["Comité d'action pédérastique révolutionnaire", 'out of scope'],
  ...reason('Spanish tree: not an organization', [
    'Homosexual Revolutionary Action Front', // a disambiguation page
    'ex-ex-gay', // a concept
    'Entendido', // a magazine
  ]),
  ['LGB Alliance', 'out of scope: an anti-trans campaign group'],
  // Pedophile advocacy groups that Wikipedia files under LGBT organizations.
  // Never imported, whatever tree they appear in.
  ['North American Man/Boy Love Association', 'out of scope: pedophile advocacy'],
  ['Vereniging Martijn', 'out of scope: pedophile advocacy'],
  ...reason('Portuguese tree: not an organization', [
    'Signs',
    'Urania',
    'LGBT library',
    'LGBTQ+ bookshop', // journals and concepts
    'A Trajetória do Albergue David Miranda: De CPA IV a Espaço de Homenagem', // an article about a history
    'LiGay Nacional de Futebol Society', // a competition
  ]),
  ["Peoples' Democratic Congress", 'Polish tree: a general Turkish political movement'],
  ...reason('Turkish tree: not an organization', [
    'Genetically Modified Tomato Awards', // awards
    'İstanbul Onur Haftası', // Istanbul Pride Week, an event
  ]),
  ...reason('Korean tree: events and overview articles', [
    'Gyeongnam Queer Culture Festival',
    '대전퀴어문화축제',
    'Busan Queer Culture Festival',
    'Seoul Queer Culture Festival',
    'Jeonju Queer Culture Festival',
    'Jeju Queer Culture Festival',
    'LGBTI+ rights organization in South Korea', // an overview article
    'Day of Silence', // an awareness day
  ]),
  ...reason('Chinese tree: not an organization', [
    '普吉賽門歌舞團',
    '蒂芬妮歌舞團',
    '阿克莎歌舞團', // cabaret shows (venues)
    '紅頂藝人', // a drag performance troupe
    '台灣LGBT組織列表', // a list article
    '10號書坊', // a bookshop
    '全國中學學生權益研究會', // a student-rights group, not an LGBTQ body
  ]),
  ...reason('Japanese tree: not an LGBTQ organization', [
    // general churches from LGBTの教会, which lists affirming denominations
    'Evangelical Lutheran Church in America',
    'Church of Sweden',
    'Liberal Catholic Church',
    'Counter-Racist Action Collective', // an anti-racism group
    'Mark Kendall Bingham Memorial Tournament', // a recurring rugby tournament
    '二丁目の魁カミングアウト', // an idol group
    'グラマーエンジェルス', // a wrestling unit (performers)
  ]),
  ...reason('Russian tree: not an LGBTQ organization', [
    'The Satanic Temple', // a religious organization, not an LGBTQ body
    'Frameline Film Festival', // an event
    'Axel Hotels', // a hotel chain: hotels table
    'Equaldex', // a website
  ]),
  ...reason('Swedish tree: not a queer organization', [
    'Liberals',
    'Pirate Party', // general parties that entered via their LGBT wings
    'Svenska politiska organisationer för sexuella minoriteter', // an overview article
  ]),
  ...reason('Dutch tree: a general article about a kind of thing', [
    'LGBTQ museum',
    'LGBT student organization',
    'rainbow house',
  ]),
  ...reason('Italian tree: not an LGBTQ organization', [
    'Libreria Babele', // a bookshop: venues table
    "Women's Freedom League", // a suffrage organization
    'Association for Women in Psychology',
  ]),
]);

/**
 * Wikipedia record -> existing organization slug, where the two are the same
 * body under a different spelling (or a name match the country guard refused
 * because one side had no country). Each pair was read by hand. A null target
 * marks a namesake that is a DIFFERENT body: insert it, do not merge.
 */
export const MANUAL_MERGES = new Map([
  ['Body Positive', null], // NZ HIV charity vs a UK body of the same name
  ['CHAPS', null], // UK gay men's HIV partnership vs a Hong Kong "Chaps"
  ['Lesbian, Gay, Bisexual & Transgender Community Center', null], // NYC; existing row is San Francisco
  ['Jerusalem Open House', null], // shares a domain with its clinic programme, a separate row
  // German tree (crawl --lang de)
  [
    'Liberale Schwule, Lesben, Bi, Trans und Queer',
    'lisl-liberale-schwule-lesben-bi-trans-und-queer-lisl-liberal-gays-lesbians-bisexuals-trans-and-queers',
  ],
  [
    'Norwegian National Association for Lesbian, Gay, Bisexual and Transgender People',
    'fri-foreningen-for-kjonns-og-seksualitetsmangfold-location-2b887d57-e3d7-4dcf-88df-370827313a65',
  ],
  [
    'HOSI Linz',
    'homosexuelle-initiative-linz-hosi-linz-the-lesbian-and-gay-movement-in-upper-austria',
  ],
  ['SPDqueer', 'spdqueer-working-group-in-the-spd-for-acceptance-and-equality'],
  // French tree (crawl --lang fr)
  ['Éros (collectif)', null], // the existing "Eros" row is a venue-derived namesake
  ['Front of Gay Liberation of Catalonia', 'front-alliberament-gai-de-catalunya'],
  [
    'Equality for Gays And Lesbians In The European Institutions',
    'egalite-equality-for-gays-and-lesbians-in-the-european-institutions',
  ],
  ['Fondation émergence', 'fondation-emergence-inc'],
  ['David et Jonathan', 'david-and-jonathan'],
  ["Samoa Fa'afafine Association", 'samoa-faafafine-association-inc'],
  ["Tonga Leitis' Association", 'tonga-leiti-s-association-tla'],
  ['LGBTQ+ Community Centre of Montréal', 'lgbtq-community-center-of-montreal-ccglm'],
  ['Comité IDAHO', 'comite-idaho-france'],
  ['Abu Nawas', 'abu-nawas-algerie'],
  [
    'Universités d’été euroméditerranéennes des homosexualités',
    'universites-des-ete-euro-mediterraneennes-des-homosexualites',
  ],
  // Spanish tree (crawl --lang es)
  ['Togayher', null], // Spanish; the existing "Togayther" is Swiss
  ['COMCAVIS TRANS', 'comcavis-trans'],
  ['CIPAC', 'cipac'],
  ['MULABI', 'mulabi'],
  ['Intersex Peer Support Australia', 'intersex-peer-support-australia-ipsa'],
  [
    'Red Empresarial por la Diversidad e Inclusión LGBTI (REDI)',
    'asociacion-red-empresarial-por-la-diversidad-e-inclusion',
  ],
  ['Clóset de Sor Juana', 'el-closet-de-sor-juana'],
  ['Intersex UK', 'intersexuk-iuk'],
  ["Observatori contra l'LGTBI-fòbia", 'observatori-contra-l-homofobia'],
  // Ukrainian tree (crawl --lang uk)
  ['Гей-альянс Україна', 'gay-alliance-ukraine'],
  ['Gender Zed', 'gender-z'],
  ['Точка опори', 'all-ukrainian-charitable-organization-tochka-opory'],
  // Turkish tree (crawl --lang tr)
  ['Oii-Chinese', 'organisation-intersex-international-chinese'],
  ['Pembe Hayat', 'pink-life-lgbti-solidarity-association'],
  ['Siyah Pembe Üçgen', 'black-pink-triangle-izmir-association-siyah-pembe-izmir'],
  ['LİSTAG', 'listag-families-of-lgbt-in-istanbul'],
  // Korean tree (crawl --lang ko)
  [
    'Korean Sexual-minority Culture & Rights Center',
    'korean-sexual-minority-culture-and-rights-center',
  ],
  // Chinese tree (crawl --lang zh)
  ['香港女同盟會', 'women-coalition-of-hksar'],
  // Japanese tree (crawl --lang ja)
  ['PinkNews', 'pinknews-qc-listing-7131'],
  ['Tokyo Rainbow Pride', 'tokyo-rainbow-pride-npo-identity-d5f70f95-1a28-4861-909d-a4ba9e47cd97'],
  // Russian tree (crawl --lang ru)
  ['Гей-Форум Украины', 'all-ukrainian-public-organization-gay-forum-of-ukraine'],
  // Polish tree (crawl --lang pl)
  ['Fundacja Równości', 'fundacja-rownosci-equality-foundation'],
  ['Fundusz dla Odmiany', 'fundusz-dla-odmiany-for-a-change-fund'],
  [
    'Stowarzyszenie na rzecz osób LGBT Tolerado',
    'tolerado-stowarzyszenie-na-rzecz-osob-lgbt-identity-2e6f4d1c-6d5d-43c9-baf9-521f81fe0449',
  ],
  // Dutch tree (crawl --lang nl)
  ['Sappho (vereniging)', null], // Dutch; the existing "Sappho" is not this body
  ['Apollo (homojongerenvereniging)', null], // Dutch; the existing "Apollo" is Swiss
  // Portuguese tree (crawl --lang pt)
  ['European Pride Organisers Association', 'european-pride-organisers-association'],
  // Italian tree (crawl --lang it)
  ['Gay Lib', null], // Italian; the existing "GayLib" is French
  ['Federation of Gay Games', 'federation-of-gay-games-org'],
  [
    'Associazione Ricreativa Circoli Omosessuali',
    'arco-associazione-ricreativa-circoli-omosessuali',
  ],
  [
    'Transgender Education Advocates (TEA) of Utah',
    'transgender-education-advocates-of-utah-identity-aefd400b-7fbb-472f-a3e3-f903e8a889ad',
  ],
  [
    'Gay and Lesbian International Sport Association',
    'gay-and-lesbian-international-sport-association-glisa',
  ],
  ['Gay Asian Pacific Alliance', 'gay-asian-pacific-alliance-gapa'],
  ['The Malta LGBTIQ Rights Movement', 'malta-lgbtiq-rights-movement'],
  ['National LGBT Bar Association', 'the-national-lgbt-bar-association'],
  ['Israel Gay Youth', 'igy-israel-gay-youth-location-882a1553-5221-461c-9daa-e8d26306c6e9'],
  [
    'Asian Pacific Islander Queer Women and Transgender Community',
    'asian-pacific-islander-queer-women-and-transgender-community-apiqwtc-org',
  ],
  ['Harrington Park Press', 'harrington-park-press-llc'],
  [
    'Society of Trans Women of the Philippines',
    'society-of-the-transsexual-women-of-the-philippines',
  ],
  [
    'Association of Nordic LGBT Student Organizations',
    'association-of-nordic-and-pol-balt-lgbtq-student-organizations',
  ],
  ['Time Out Youth', 'time-out-youth-center-location-f1b72e0f-8870-47c4-90b9-28f3e4da240c'],
  [
    'Stowarzyszenie Miłość Nie Wyklucza',
    'mi-o-nie-wyklucza-identity-2653309b-2741-42a3-8942-930155fecc75',
  ],
  ['More Light Presbyterians', 'more-light-presbyterians-for-lgbt-concerns'],
  ['GAYa Nusantara', 'gaya-nusantara-foundation'],
  ['Anjaree', 'anjaree-group'],
  ['Transgender Resource Center', 'transgender-resources-centre'],
  [
    'Sexual Compulsives Anonymous',
    'sexual-compulsives-anonymous-identity-e1f59f06-21ad-4e67-86a0-aadb8e63dbaf',
  ],
  ['Federación Plataforma Trans', 'federacion-plataforma-trans'],
  ['Te Tiare Association', 'te-tiare-association'],
  ['Identoba', 'identoba'],
  ['LGBT Faroe Islands', 'lgbt-faroe-islands'],
  ['Tarab NYC', 'tarab-nyc-identity-666f1047-3049-43bb-8a03-a20a4968eb60'],
  ['Stud Brno', 'stud-brno-identity-58a428d3-498e-40bc-96d3-593906afa7c3'],
  ['Pride Northwest', 'pride-northwest-qc-organizer-10289'],
  [
    'Queer Chennai Chronicles',
    'queer-chennai-chronicles-identity-e147e6fb-e216-440b-8237-304a2fdcb798',
  ],
  ['Center for Black Equity', 'center-for-black-equity-qc-listing-2093'],
  [
    'Queer Women of Color Media Arts Project',
    'queer-women-of-color-media-arts-project-location-582f14de-2f27-402b-8e9d-53b4de966d2b',
  ],
  [
    'Kolkata Rainbow Pride Festival',
    'kolkata-rainbow-pride-festival-identity-4a4624d6-e7e3-4ef8-883e-072cb123309b',
  ],
]);

/**
 * Directory roles for a full-tree record, from its category paths.
 *
 * `support` is the help directory: a reader looking for a hotline must only be
 * handed health, youth, family/peer-support bodies and community centres.
 * `advocacy` is the political lane the first import created. Everything else
 * is `community`. Several roles may apply. A defunct record never gets
 * `support`.
 */
export function rolesForPaths(paths, isDefunct = false) {
  const text = (paths ?? []).join(' | ');
  const roles = new Set();
  if (
    /political|advocacy|rights organi|affiliate organizations of political parties|Bürgerrechtsorganisation|défense des droits|Association politique|lobbying|lutte contre l'homophobie|defensa política|Frentes de liberación|diritti LGBT|direitos LGBT|Politiska organisationer|Правозащитные|LGBT政黨|hakları kuruluşları/i.test(
      text,
    )
  ) {
    roles.add('advocacy');
  }
  if (
    /health organi|family and peer support|community cent(er|re)s|youth organi|LGBT lié à la santé|Centre gay et lesbien|Centre LGBT/i.test(
      text,
    )
  ) {
    // A dissolved body is never offered as help.
    if (!isDefunct && !/Former LGBTQ community cent/i.test(text)) roles.add('support');
  }
  if (/publishing companies/i.test(text)) roles.add('publisher');
  if (roles.size === 0) roles.add('community');
  return [...roles];
}

// ---------------------------------------------------------------------------
// Non-organizations in the trees (import-wikipedia-lgbtq-other.mjs)
// ---------------------------------------------------------------------------

/** Skipped branches that are never routed: not the LGBTQ movement. */
const NEVER_VIA =
  /Romania|Moldova|oppose LGBTQ|anti-LGBT|反LGBT|反同性|Affirming|ブルームズベリー|Associação ILGA Portugal|Prémio|Assembleia|Partido/i;
const FESTIVAL_VIA = /film festivals|Marche des fiertés|Gay Games/i;
const VENUE_VIA =
  /drinking establishments|bars\b|nightclubs|bookstores|bookshops|Commerce LGBT|Librairie|Гей-бары/i;

const FESTIVAL_P31 =
  /pride|festival|recurring event|annual event|LGBTQ\+ event|convention|conference|sporting event|competition/i;
const VENUE_P31 =
  /\bbar\b|nightclub|bookshop|bookstore|book vendor|sex club|bathhouse|sauna|restaurant|caf[eé]|bed and breakfast|cabaret|hotel|gay village/i;
/** Never a thing to route: lists, overviews, awareness days. */
const JUNK_P31 =
  /Wikimedia list article|Wikimedia category|aspect in a geographic region|awareness day|awareness period|group of awards|event edition|conference|convention|pride in a geographic region|pageant|frazione|disambiguation/i;

// Event trees list award winners and festival jurors as people; being in one
// is no evidence of an LGBTQ connection, so people come only from activist trees.
const PERSON_NEVER_VIA =
  /^(Catégorie:Événement LGBT|Catégorie:Marche des fiertés|Catégorie:Festival (de cinéma )?LGBT|Kategorie:LGBT-Veranstaltung|Categoría:(Eventos|Orgullo|Festivales de cine) LGBT|Categoria:(Eventi LGBT|Festival cinematografici LGBT|Eventos LGBT|Festivais de cinema LGBT)|Categorie:Homo-evenement)$/;

/** Hand-read: concepts, single editions, awards, chains and buildings. */
const NOT_ROUTED = new Set([
  // nl: title contests, not festivals
  'Femme van het Jaar',
  'Mister Gay Belgium',
  'International Conference on Bisexuality',
  // es: Categoría:Eventos LGBT, not recurring festivals
  'International Drag Day',
  'T Boy Wrestling',
  'Todo Mundo no Rio',
  'Lesbian Feminist Meeting of Latin America and the Caribbean',
  'First Black Lesbian Conference',
  'International Colloquium on Sapphic Writings',
  'Pride celebrations in Bolivia',
  // fr: Catégorie:Événement LGBT, not LGBTQ events
  'Espoo Ciné International Film Festival',
  "Equis, Ecuador's feminist film festival",
  'Lyon Antifa Fest',
  'Badminton bei den Gay Games', // a sport at the Gay Games, not an event
  'Pride parade',
  'Christopher Street Day',
  'Dyke March',
  'Gay Shame',
  'Trans March',
  'Queer Culture Festival',
  'Day Without Art',
  '1982 Gay Games',
  '2018 Gay Games',
  '2023 Gay Games',
  '2026 Gay Games',
  'Valais/Wallis Pride 2015',
  'Lesbian and Gay Pride & Friends (in Sion, CH)',
  '5th International AIDS Conference',
  'Atlanta Film Festival',
  'QCinema International Film Festival', // general film festivals
  'Inter-LGBT',
  'FestiGays',
  'Out On Screen', // organizations
  'gay bar',
  'Monbijou',
  'Magic-City',
  'Le Palace',
  'Axel Hotels',
  "Hamburger Mary's",
  'Building at 813–815 W. Second Street',
  'Le Badaboum',
]);

/** Wikipedia name -> existing festival slug (same festival, different name). */
export const FESTIVAL_SAME = new Map([
  ['Madrid Pride', 'mado-madrid-pride'],
  // es: Categoría:Eventos LGBT
  ['Metro Manila Pride March', 'metro-manila-pride'],
  ['Guadalajara Gay Pride', 'guadalajara-pride'],
  ['Mexico City Pride', 'mexico-city-gay-pride'],
  ['Pride Puerto Rico', 'puerto-rico-pride'],
  ['Shanghai Pride', 'shanghai-gay-pride'],
  ['Baltic Pride', 'baltic-pride-tallinn'],
  ['Luxembourg Pride', 'luxembourg-pride-week'],
  ['Copenhagen Pride', 'copenhagen-gay-pride'],
  // de: Kategorie:LGBT-Veranstaltung
  ['Christopher Street Day in Nürnberg', 'csd-nurnberg'],
  ['Hamburg Pride', 'hamburg-pride-csd'],
  ['Münchner Christopher Street Day', 'csd-muenchen'],
  ['Vienna Pride Parade', 'vienna-gay-pride-regenbogenparade'],
  ['São Paulo LGBTQ Pride Parade', 's-o-paulo-pride'],
  ['Parada Równości', 'warsaw-pride-parada-rowno-ci'],
  ['Zurich Pride Festival', 'zurich-pride'],
  ['Pride London', 'london-pride'],
  ['Berlin Pride', 'berlin-pride-csd'],
  ['Dublin Pride', 'dublin-gay-pride'],
  ['Tbilisi Pride', 'tbilisi-pride-week'],
  ['Fierté Montréal', 'montreal-pride-fierte'],
  ['Sydney Mardi Gras', 'sydney-gay-and-lesbian-mardi-gras'],
  ['Inside Out Film and Video Festival', 'inside-out-toronto-2slgbtq-film-festival'],
  ['Iris Prize', 'iris-prize-lgbtq-film-festival'],
  ['In&Out', 'inandout-festival-nice'],
  ['Queer Lisboa', 'queer-lisboa-international-queer-film-festival'],
  ['BFI Flare: London LGBTQIA+ Film Festival', 'bfi-flare'],
  ['Paris Pride', 'marche-des-fiertes-paris'],
  ['NYC Pride March', 'nyc-pride-weekend'],
  ['St. Pete Pride', 'st-pete-pride-weekend'],
  ['Pride Toronto', 'toronto-pride-weekend'],
]);

export function classifyOther(rec) {
  if (NOT_ROUTED.has(rec.name) || NOT_ROUTED.has(rec.label)) return null;
  // A dated single edition ("1977 Barcelona Gay Pride demonstration",
  // "WorldPride Madrid 2017") belongs to its festival, not beside it.
  if (/^(19|20)\d\d\b|\b(19|20)\d\d$/.test(rec.label ?? rec.name ?? '')) return null;
  const l = (rec.p31Labels ?? []).join(' | ');
  const via = (rec.skippedVia ?? []).join(' | ');
  if (NEVER_VIA.test(via)) return null;
  if (JUNK_P31.test(l)) return null;
  if (/(^|\| )human( \||$)/.test(l)) {
    const vias = rec.skippedVia ?? [];
    return vias.length && vias.every((v) => PERSON_NEVER_VIA.test(v)) ? null : 'person';
  }
  if (FESTIVAL_P31.test(l) || FESTIVAL_VIA.test(via)) return 'festival';
  if (VENUE_P31.test(l) || VENUE_VIA.test(via)) return 'venue';
  return null;
}

export function festivalType(rec) {
  const l = `${(rec.p31Labels ?? []).join(' ')} ${rec.name} ${(rec.skippedVia ?? []).join(' ')}`;
  if (/film/i.test(l)) return 'film';
  if (/pride|fiert|parade|march|orgullo|onur|queer culture festival/i.test(l)) return 'pride';
  if (/sport|games|tournament|rugby/i.test(l)) return 'sports';
  if (/leather|fetish/i.test(l)) return 'fetish';
  if (/festival/i.test(l)) return 'festival';
  return 'other';
}

export function venueCategory(rec) {
  const l = `${(rec.p31Labels ?? []).join(' ')} ${(rec.skippedVia ?? []).join(' ')}`;
  if (/nightclub|discoth|club/i.test(l)) return 'club';
  if (/sauna|bathhouse/i.test(l)) return 'sauna';
  if (/book|librair/i.test(l)) return 'shop';
  if (/restaurant/i.test(l)) return 'restaurant';
  if (/caf[eé]/i.test(l)) return 'cafe';
  if (/hotel|bed and breakfast/i.test(l)) return 'hotel';
  return 'bar';
}
