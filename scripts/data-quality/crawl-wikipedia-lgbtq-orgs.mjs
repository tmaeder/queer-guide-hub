#!/usr/bin/env node
// crawl-wikipedia-lgbtq-orgs.mjs - Node 20, plain fetch, no deps.
//
// Produces out/lgbtq-political-orgs.json, the input to
// import-wikipedia-lgbtq-orgs.mjs. Re-run only to refresh the corpus; the
// output is committed so the import is reproducible without re-crawling.
// Design: docs/plans/2026-09-08-lgbtq-advocacy-org-import-design.md
// Crawls Wikipedia category trees for LGBTQ political advocacy groups,
// resolves Wikidata QIDs, and pulls P31/P17/P856/P571/P576 claims.

import { writeFile } from 'node:fs/promises';

const UA = 'QueerGuideResearch/1.0 (contact: tmaeder@me.com; research task, low volume)';
// `--lang de|fr`: the German `Kategorie:LGBT-Organisation` or French
// `Catégorie:Association ou organisme LGBT` tree (implies --all).
const LANG = process.argv.includes('--lang')
  ? process.argv[process.argv.indexOf('--lang') + 1]
  : null;
if (
  LANG &&
  !['de', 'fr', 'es', 'it', 'pt', 'nl', 'sv', 'pl', 'ru', 'ja', 'zh', 'ko', 'tr', 'uk'].includes(
    LANG,
  )
)
  throw new Error(`unsupported --lang ${LANG}`);
const LOCAL = Boolean(LANG);
const WIKI_API = `https://${LANG ?? 'en'}.wikipedia.org/w/api.php`;
const WD_API = 'https://www.wikidata.org/w/api.php';

// `--all` crawls the whole `Category:LGBTQ organizations` tree instead of the
// political branch (design doc § "Full-tree extension").
const ALL = LOCAL || process.argv.includes('--all');

const POLITICAL_ROOTS = [
  'Category:LGBTQ political organizations',
  'Category:LGBTQ political advocacy groups',
  'Category:LGBTQ political advocacy groups by country',
  'Category:Defunct LGBTQ political advocacy groups',
  'Category:International LGBTQ political advocacy groups',
  'Category:LGBTQ political parties',
  'Category:LGBTQ affiliate organizations of political parties',
];

const LOCAL_ROOT = {
  de: 'Kategorie:LGBT-Organisation',
  fr: 'Catégorie:Association ou organisme LGBT',
  es: 'Categoría:Organizaciones LGBT',
  it: 'Categoria:Organizzazioni LGBT',
  pt: 'Categoria:Organizações LGBT',
  nl: 'Categorie:Homo-organisatie',
  sv: 'Kategori:HBTQ-organisationer',
  pl: 'Kategoria:Organizacje LGBT',
  ru: 'Категория:ЛГБТ-организации',
  ja: 'Category:LGBT関連の組織',
  zh: 'Category:LGBT組織',
  ko: '분류:성소수자 단체',
  tr: 'Kategori:LGBTİ+ kuruluşları',
  uk: 'Категорія:ЛГБТ-організації',
};
// `--lang de --roots 'Kategorie:A|Kategorie:B'` crawls other content-type trees
// (Prides, festivals, activists) whose articles all go to the routing importer,
// so every article is recorded as skipped via its root.
const EXTRA_ROOTS = process.argv.includes('--roots')
  ? process.argv[process.argv.indexOf('--roots') + 1].split('|')
  : null;
const ROOTS =
  EXTRA_ROOTS ??
  (LOCAL ? [LOCAL_ROOT[LANG]] : ALL ? ['Category:LGBTQ organizations'] : POLITICAL_ROOTS);
const MAX_DEPTH = ALL ? 5 : 3;
const SKIPPED = Boolean(EXTRA_ROOTS) || process.argv.includes('--skipped');
const OUT_BASE = LOCAL
  ? `lgbtq-orgs-${LANG}.json`
  : ALL
    ? 'lgbtq-orgs-all.json'
    : 'lgbtq-political-orgs.json';
const OUT_FILE = EXTRA_ROOTS
  ? OUT_BASE.replace(/\.json$/, '-roots.json')
  : SKIPPED
    ? OUT_BASE.replace(/\.json$/, '-skipped.json')
    : OUT_BASE;

/**
 * Categories the full-tree walk neither records nor descends into. Measured on
 * the 2027-01-01 crawl: without this the tree leaks into 218 Romanian
 * politicians (via party categories), member/people/clergy lists of eponymous
 * groups, anti-LGBTQ organizations, and venues/events that have their own
 * tables (bars, nightclubs, bookstores, film festivals). Affirming churches are
 * general congregations that accept LGBTQ members, not LGBTQ organizations.
 * Eponymous categories of a drag act or ballroom house hold its works and
 * members; the act itself is filed directly under its parent category.
 */
const SKIP_BY_LANG = {
  uk: /Гей-бари|клуби|Персоналії|Члени|Активісти|Політики|Прайд|Фестивал|Фільм|Заходи|Сауни|Книгарні|Премії|Журнали|Сайти|Списки/i,
  tr: /karşıtı|Kişiler|Üyeler|Aktivistler|Politikacılar|Onur Yürüyüşü|Festival|Film|Etkinlik|Barlar|Gece kulüpleri|Sauna|Kitapçı|Ödül|Dergi|Web siteleri|Listeler/i,
  ko: /반동성애|반성소수자|인물|회원|활동가|정치인|퍼레이드|축제|영화제|영화|행사|바\b|클럽|사우나|서점|상\b|잡지|웹사이트|목록/,
  zh: /反LGBT|反同性|人物|成员|成員|活动家|活動家|政治人物|遊行|游行|骄傲|驕傲|影展|电影|電影|活動|酒吧|夜店|桑拿|書店|书店|獎|奖|雜誌|杂志|網站|网站|列表/,
  ja: /反LGBT|反同性結婚|ブルームズベリー|人物|会員|活動家|政治家|パレード|プライド|映画祭|映画|イベント|バー|クラブ|サウナ|書店|賞|雑誌|ウェブサイト|一覧/,
  ru: /Гей-бары|клубы|Персоналии|Члены|Активисты|Политики|Прайд|Фестивал|Фильм|Мероприятия|Сауны|Книжные|Премии|Журналы|Сайты|Списки/i,
  de: /Person|Mitglied|Politiker|Veranstaltung|Festival|Film|Lokal|Kneipe|Bar\b|Diskothek|Sauna|Buchhandlung|Preis|Auszeichnung|Medien|Zeitschrift|Website|Liste/i,
  pl: /Ludzie|Osoby|Członkowie|Działacze|Politycy|Parady|Festiwal|Film|Wydarzenia|Kluby nocne|Bary|Sauny|Księgarnie|Nagrody|Czasopisma|Strony internetowe|Listy/i,
  sv: /Personer|Medlemmar|Aktivister|Politiker|Pride|Festival|Film|Evenemang|Barer|Nattklubbar|Bastu|Bokhandlar|Priser|Utmärkelser|Tidskrifter|Webbplatser|Listor/i,
  nl: /Persoon|Personen|Lid van|Leden|Activist|Politicus|Pride|Festival|Film|Evenement|Café|Bar\b|Discotheek|Sauna|Boekhandel|Prijs|Tijdschrift|Website|Lijst/i,
  pt: /Prémio|Prêmio|Assembleia|Partido|anti-LGBT|Associação ILGA|Pessoas|Membros|Ativistas|Políticos|Parada|Orgulho|Festiva|Filmes|Cinema|Eventos|Bares|Boates|Saunas|Livrarias|Prêmios|Revistas|Sítios|Sites|Listas/i,
  it: /Persone|Membri|Attivisti|Politici|Pride|Festival|Film|Eventi|Locali|Bar\b|Discoteche|Saune|Librerie|Premi|Riviste|Siti web|Liste/i,
  es: /Gay Games|Personas|Miembros|Activistas|Políticos|Marchas|Orgullo|Festival|Películas|Cine|Eventos|Bares|Discotecas|Saunas|Librerías|Premios|Medios|Revistas|Sitios web|Anexo|Lista/i,
  fr: /Commerce LGBT|Personnalit|Membre|Militant|Politicien|Marche des fiertés|Festival|Film|Événement|Bar\b|Boîte de nuit|Sauna|Librairie|Prix|Récompense|Média|Revue|Magazine|Site web|Liste/i,
};
const SKIP_CATEGORY = LOCAL
  ? SKIP_BY_LANG[LANG]
  : ALL
    ? /(?:members|people|politicians|MEPs|clergy|songs|albums)$|Chairpersons|Presidents of|oppose LGBTQ|drinking establishments|bars\b|nightclubs|bookstores|bookshops|film festivals|Affirming|National Liberal Party|Social Democratic Party|House of |Trixie and Katya|Hinge and Bracket|Trockaderos|DWV \(group\)|Sisters of Perpetual Indulgence|Mattachine Society$/i
    : null;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJSON(url, { retries = 6 } = {}) {
  let attempt = 0;
  while (true) {
    attempt++;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after')) || 0;
        const wait = Math.max(ra * 1000, 1000 * 2 ** attempt);
        console.error(`[429] backing off ${wait}ms :: ${url}`);
        await sleep(wait);
        if (attempt > retries) throw new Error('429 retries exhausted: ' + url);
        continue;
      }
      if (!res.ok) {
        if (res.status >= 500 && attempt <= retries) {
          const wait = 1000 * 2 ** attempt;
          console.error(`[${res.status}] retrying in ${wait}ms :: ${url}`);
          await sleep(wait);
          continue;
        }
        throw new Error(`HTTP ${res.status} :: ${url}`);
      }
      return await res.json();
    } catch (e) {
      if (attempt > retries) throw e;
      const wait = 1000 * 2 ** attempt;
      console.error(`[err ${e.message}] retrying in ${wait}ms :: ${url}`);
      await sleep(wait);
    }
  }
}

// ---------- category walk ----------

const categoryCache = new Map(); // title -> {pages:[{title}], subcats:[{title}]}

async function getCategoryMembers(categoryTitle) {
  if (categoryCache.has(categoryTitle)) return categoryCache.get(categoryTitle);
  const pages = [];
  const subcats = [];
  let cmcontinue = undefined;
  do {
    const params = new URLSearchParams({
      action: 'query',
      list: 'categorymembers',
      cmtitle: categoryTitle,
      cmtype: 'page|subcat',
      cmlimit: '500',
      format: 'json',
      formatversion: '2',
    });
    if (cmcontinue) params.set('cmcontinue', cmcontinue);
    const url = `${WIKI_API}?${params.toString()}`;
    const data = await fetchJSON(url);
    const members = data?.query?.categorymembers || [];
    for (const m of members) {
      if (m.ns === 14) subcats.push({ title: m.title });
      else if (m.ns === 0) pages.push({ title: m.title });
      // ignore other namespaces (templates, etc.)
    }
    cmcontinue = data?.continue?.cmcontinue;
    await sleep(60); // be polite
  } while (cmcontinue);
  const result = { pages, subcats };
  categoryCache.set(categoryTitle, result);
  return result;
}

function deriveCountryFromCategoryTitle(catTitle) {
  const name = catTitle.replace(/^Category:/, '');
  if (ALL && !LOCAL) {
    // "<LGBTQ … organizations|groups|centers|…> (based) in X" -> X
    const g = name.match(
      /(?:organi[sz]ations|groups|centers|centres|choirs|associations|charities|archives|parties)(?: based)? in (.+)$/i,
    );
    if (g) return g[1].trim();
  }
  // "LGBTQ political advocacy groups in X" -> X
  let m = name.match(/^LGBTQ political advocacy groups in (.+)$/i);
  if (m) return m[1].trim();
  m = name.match(/^Defunct LGBTQ political advocacy groups in (.+)$/i);
  if (m) return m[1].trim();
  m = name.match(/^LGBTQ political parties in (.+)$/i);
  if (m) return m[1].trim();
  m = name.match(/^LGBTQ political organizations in (.+)$/i);
  if (m) return m[1].trim();
  return null;
}

// article title -> { paths: Set<string>, roots: Set<string>, countries: Set<string> }
const articles = new Map();
const rootArticleSets = new Map(); // root -> Set<title>
const categoriesVisitedGlobal = new Set();
const categoryDepthSeen = new Map(); // title -> min depth seen (for reporting)

function recordArticle(title, root, path, country, via = null) {
  let a = articles.get(title);
  if (!a) {
    a = { paths: new Set(), roots: new Set(), countries: new Set(), via: new Set() };
    articles.set(title, a);
  }
  if (via) a.via.add(via);
  a.roots.add(root);
  if (a.paths.size < 6) a.paths.add(path.join(' > '));
  if (country) a.countries.add(country);

  if (!rootArticleSets.has(root)) rootArticleSets.set(root, new Set());
  rootArticleSets.get(root).add(title);
}

async function walkRoot(rootTitle) {
  const visited = new Set(); // per-root cycle guard
  const queue = [
    { title: rootTitle, depth: 0, path: [rootTitle], via: EXTRA_ROOTS ? rootTitle : null },
  ];
  let categoriesProcessed = 0;
  while (queue.length) {
    const { title, depth, path } = queue[0];
    let { via } = queue.shift();
    if (visited.has(title)) continue;
    visited.add(title);
    categoriesVisitedGlobal.add(title);
    const prevDepth = categoryDepthSeen.get(title);
    if (prevDepth === undefined || depth < prevDepth) categoryDepthSeen.set(title, depth);

    let members;
    try {
      members = await getCategoryMembers(title);
    } catch (e) {
      console.error(`FAILED category fetch ${title}: ${e.message}`);
      continue;
    }
    categoriesProcessed++;

    // derive country from this category node's own name, or fall back to any ancestor in path
    let country = deriveCountryFromCategoryTitle(title);
    if (!country) {
      for (let i = path.length - 1; i >= 0; i--) {
        const c = deriveCountryFromCategoryTitle(path[i]);
        if (c) {
          country = c;
          break;
        }
      }
    }

    // A skipped branch (people, festivals, bars, …) is not organizations. With
    // --skipped the crawl records ONLY those branches, tagged with the category
    // that was skipped, so the importer for the other content types can route
    // them (import-wikipedia-lgbtq-other.mjs).
    if (!via && SKIP_CATEGORY && depth > 0 && SKIP_CATEGORY.test(title)) {
      if (!SKIPPED) continue;
      via = title;
    }
    if (SKIPPED ? via : !via) {
      for (const p of members.pages) recordArticle(p.title, rootTitle, path, country, via);
    }

    if (depth < MAX_DEPTH) {
      for (const sc of members.subcats) {
        if (!visited.has(sc.title)) {
          queue.push({ title: sc.title, depth: depth + 1, path: [...path, sc.title], via });
        }
      }
    }
  }
  console.error(
    `[root done] ${rootTitle} :: categories processed=${categoriesProcessed}, distinct articles=${rootArticleSets.get(rootTitle)?.size || 0}`,
  );
}

// ---------- Wikidata QID resolution ----------

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function resolveQids(titles) {
  const titleToQid = new Map();
  const batches = chunk(titles, 50);
  let i = 0;
  for (const batch of batches) {
    i++;
    const params = new URLSearchParams({
      action: 'query',
      prop: 'pageprops',
      ppprop: 'wikibase_item',
      titles: batch.join('|'),
      format: 'json',
      formatversion: '2',
      redirects: '1',
    });
    const url = `${WIKI_API}?${params.toString()}`;
    const data = await fetchJSON(url);
    const pages = data?.query?.pages || [];
    // build redirect map: from -> to
    const redirectMap = new Map();
    for (const r of data?.query?.redirects || []) redirectMap.set(r.from, r.to);
    // build normalized map: from -> to
    const normMap = new Map();
    for (const n of data?.query?.normalized || []) normMap.set(n.from, n.to);

    const pageByFinalTitle = new Map();
    for (const p of pages) pageByFinalTitle.set(p.title, p);

    for (const origTitle of batch) {
      let cur = origTitle;
      if (normMap.has(cur)) cur = normMap.get(cur);
      if (redirectMap.has(cur)) cur = redirectMap.get(cur);
      const page = pageByFinalTitle.get(cur);
      const qid = page?.pageprops?.wikibase_item;
      if (qid) titleToQid.set(origTitle, qid);
    }
    console.error(`[qid batch ${i}/${batches.length}] resolved so far: ${titleToQid.size}`);
    await sleep(60);
  }
  return titleToQid;
}

// ---------- Wikidata entity fetch ----------

async function fetchEntities(qids) {
  const entityById = new Map();
  const batches = chunk(qids, 50);
  let i = 0;
  for (const batch of batches) {
    i++;
    const params = new URLSearchParams({
      action: 'wbgetentities',
      ids: batch.join('|'),
      props: 'claims|labels|sitelinks',
      languages: 'en',
      format: 'json',
      formatversion: '2',
    });
    const url = `${WD_API}?${params.toString()}`;
    const data = await fetchJSON(url);
    const ents = data?.entities || {};
    for (const [id, ent] of Object.entries(ents)) {
      entityById.set(id, ent);
    }
    console.error(`[entity batch ${i}/${batches.length}] total entities: ${entityById.size}`);
    await sleep(60);
  }
  return entityById;
}

function getClaimValues(entity, prop) {
  const claims = entity?.claims?.[prop];
  if (!claims) return [];
  const out = [];
  for (const c of claims) {
    const mainsnak = c.mainsnak;
    if (!mainsnak || mainsnak.snaktype !== 'value') continue;
    const dv = mainsnak.datavalue;
    if (!dv) continue;
    if (dv.type === 'wikibase-entityid') out.push(dv.value.id);
    else if (dv.type === 'string') out.push(dv.value);
    else if (dv.type === 'time') out.push(dv.value.time);
    else out.push(JSON.stringify(dv.value));
  }
  return out;
}

// ---------- MAIN ----------

async function main() {
  console.error('=== STEP 1: crawling category trees ===');
  for (const root of ROOTS) {
    await walkRoot(root);
  }

  console.error(`\n=== category crawl summary ===`);
  console.error(`Distinct categories visited (all roots): ${categoriesVisitedGlobal.size}`);
  console.error(`Distinct articles found (all roots): ${articles.size}`);

  const allTitles = [...articles.keys()];

  console.error('\n=== STEP 2: resolving Wikidata QIDs ===');
  const titleToQid = await resolveQids(allTitles);
  console.error(`Resolved QIDs for ${titleToQid.size} / ${allTitles.length} articles`);

  const distinctQids = [...new Set(titleToQid.values())];
  console.error(`Distinct QIDs: ${distinctQids.length}`);

  console.error('\n=== STEP 3: fetching Wikidata entities ===');
  const entityById = await fetchEntities(distinctQids);

  // Collect P31 + P17 QIDs that need labels
  const labelNeeded = new Set();
  for (const ent of entityById.values()) {
    for (const q of getClaimValues(ent, 'P31')) labelNeeded.add(q);
    for (const q of getClaimValues(ent, 'P17')) labelNeeded.add(q);
    // Location, for festivals and venues in the --skipped crawl.
    for (const q of getClaimValues(ent, 'P131')) labelNeeded.add(q);
  }
  console.error(`\n=== STEP 4: fetching labels for ${labelNeeded.size} P31/P17 QIDs ===`);
  const labelEntities = await fetchEntities([...labelNeeded]);
  const labelById = new Map();
  for (const [id, ent] of labelEntities.entries()) {
    labelById.set(id, ent?.labels?.en?.value || id);
  }

  // ---------- Build per-article record ----------
  const records = [];
  for (const [title, meta] of articles.entries()) {
    const qid = titleToQid.get(title) || null;
    const ent = qid ? entityById.get(qid) : null;
    const p31 = ent ? getClaimValues(ent, 'P31') : [];
    const p17 = ent ? getClaimValues(ent, 'P17') : [];
    const p856 = ent ? getClaimValues(ent, 'P856') : [];
    const p571 = ent ? getClaimValues(ent, 'P571') : [];
    const p576 = ent ? getClaimValues(ent, 'P576') : [];
    const p1448 = ent ? getClaimValues(ent, 'P1448') : [];
    const p131 = ent ? getClaimValues(ent, 'P131') : [];
    const label = ent?.labels?.en?.value || null;
    records.push({
      title,
      roots: [...meta.roots],
      paths: [...meta.paths],
      categoryCountries: [...meta.countries],
      qid,
      wikidataLabel: label,
      skippedVia: [...meta.via],
      enwikiTitle: ent?.sitelinks?.enwiki?.title ?? null,
      p31,
      p31Labels: p31.map((q) => labelById.get(q) || q),
      p17,
      p17Labels: p17.map((q) => labelById.get(q) || q),
      p856,
      p571,
      p576,
      p1448,
      p131Labels: p131.map((q) => labelById.get(q) || q),
      p569: ent ? getClaimValues(ent, 'P569') : [],
      p570: ent ? getClaimValues(ent, 'P570') : [],
    });
  }

  const outPath = new URL(`./out/${OUT_FILE}`, import.meta.url).pathname;
  await writeFile(
    outPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        roots: ROOTS,
        maxDepth: MAX_DEPTH,
        categoriesVisited: categoriesVisitedGlobal.size,
        distinctArticles: articles.size,
        rootCounts: Object.fromEntries([...rootArticleSets.entries()].map(([r, s]) => [r, s.size])),
        records,
      },
      null,
      2,
    ),
  );
  console.error(`\nWrote ${outPath}`);
  console.error('DONE');
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
