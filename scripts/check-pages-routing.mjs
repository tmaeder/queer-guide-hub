#!/usr/bin/env node
/**
 * Guard for the whole Cloudflare Pages routing contract: public/_redirects,
 * public/_routes.json, and the deliberate absence of public/404.html.
 *
 * Everything here encodes a production outage from 2026-08-01, all of the
 * same shape — Cloudflare accepted the deploy, printed "Deployment complete",
 * and silently did nothing with the config.
 *
 *  1. `/*  /index.html  200` was DROPPED by the _redirects parser ("Infinite
 *     loop detected in this rule and has been ignored" — Pages strips
 *     `.html`/`/index` from the target, so the rule re-enters itself). Every
 *     deep route fell through to 404.html: /help, /city/:slug, every sitemap.
 *  2. Four `/assets/* /404.html 404` rules were rejected because 404 is not a
 *     legal status here. They sat in the file for months doing nothing.
 *  3. No public/_routes.json meant wrangler had to generate one, and it reads
 *     the generated file inside a bare `catch {}` (the `routesOutputPath`
 *     branch of `pages deploy`). When that read yields nothing the Functions
 *     bundle is uploaded with NO routing config, so Cloudflare never invokes
 *     it — every Pages Function 404s while the deploy stays green. Shipping
 *     the file explicitly takes the validated branch instead, which also logs
 *     "Uploading _routes.json" so the deploy proves it happened.
 *
 * Run via `npm run check:pages-routing` (prebuild + CI).
 */

import { existsSync, readFileSync } from 'node:fs';

const REDIRECTS = 'public/_redirects';
const ROUTES = 'public/_routes.json';
const NOT_FOUND_PAGE = 'public/404.html';
const ASSET_NOT_FOUND_PAGE = 'public/assets/404.html';
const HEADERS = 'public/_headers';
const INDEX_HTML = 'index.html';

// Marker for the inline blank-page guard in index.html. It is the LAST line of
// defence for a cached document that outlived its chunks, so it gets the same
// build-fails treatment as the routing files above. See the check near the end.
const BLANK_PAGE_GUARD_MARKER = 'preload-error-reload';

// The only statuses Cloudflare Pages accepts in _redirects. Anything else is
// rejected by the parser and the rule does nothing.
const VALID_STATUSES = new Set([200, 301, 302, 303, 307, 308]);

// Dynamic _redirects rules are those containing a splat or a :placeholder.
// Cloudflare caps these at 100 per project; rules past the cap are dropped.
const MAX_DYNAMIC_RULES = 100;

// Production measurement on this Pages project (2026-09-16): rule 100
// (/tags/kolkata) returned its 301, while rule 101 (/tags/kreuzberg) and every
// later rule returned the SPA shell at 200. Wrangler uploaded the file without
// a warning. Later exact place-tag rules are safe only because middleware uses
// the shared canonical map; no other rule may sit beyond this boundary.
const MAX_EFFECTIVE_REDIRECT_RULES = 100;

// _routes.json limits, mirrored from wrangler's validateRoutes().
const ROUTES_SPEC_VERSION = 1;
const MAX_ROUTES_RULES = 100;
const MAX_ROUTES_RULE_LENGTH = 100;

const errors = [];
const warnings = [];

// ---------------------------------------------------------------- _redirects

if (!existsSync(REDIRECTS)) {
  console.error(`::error::${REDIRECTS} is missing.`);
  process.exit(1);
}

// A 404.html in the build output disables Pages' built-in SPA fallback: every
// unmatched path would render the error page instead of the app.
if (existsSync(NOT_FOUND_PAGE)) {
  errors.push(
    `${NOT_FOUND_PAGE} exists. Pages serves it for every unmatched path, which ` +
      `disables the built-in SPA fallback and 404s every deep route. Delete it, ` +
      `or replace it with an equivalent fallback and update this check.`,
  );
}

// Pages supports nearest-directory 404 pages. This one only changes
// missing /assets/*, not the root SPA fallback. Avoid immutable caching on
// the broad compiled-asset path; status-blind custom headers also apply to
// missing requests.
if (!existsSync(ASSET_NOT_FOUND_PAGE)) {
  errors.push(ASSET_NOT_FOUND_PAGE + ' is required for missing hashed asset requests.');
}
const headers = readFileSync(HEADERS, 'utf8');
const assetHeaderBlock = headers.match(/^\/assets\/\*\s*\n((?: +[^\n]+\n)*)/m)?.[1] ?? '';
if (/Cache-Control:[^\n]*immutable/i.test(assetHeaderBlock)) {
  errors.push('Do not cache missing compiled assets under an immutable /assets/* rule.');
}

const lines = readFileSync(REDIRECTS, 'utf8').split('\n');
let dynamicCount = 0;
const redirectRules = [];

lines.forEach((raw, i) => {
  const lineNo = i + 1;
  const line = raw.replace(/#.*$/, '').trim();
  if (!line) return;

  const [from, to, statusRaw] = line.split(/\s+/);
  if (!from || !to) {
    errors.push(`${REDIRECTS}:${lineNo} — malformed rule: "${raw.trim()}"`);
    return;
  }

  const status = statusRaw ? Number(statusRaw) : 302;
  redirectRules.push({ from, to, status, lineNo, line });
  if (/[*:]/.test(from)) dynamicCount += 1;

  if (!VALID_STATUSES.has(status)) {
    errors.push(
      `${REDIRECTS}:${lineNo} — status ${statusRaw} is not supported by Cloudflare ` +
        `Pages (only ${[...VALID_STATUSES].join(', ')}). The rule is silently ignored: "${line}"`,
    );
  }

  if (status === 200) {
    // Pages canonicalises `/index.html` -> `/` and strips `.html` / `/index`
    // from rewrite targets. A splat rule then re-matches its own target and
    // the parser drops it; a static rule 308-redirects instead of rewriting.
    if (to.endsWith('.html') || to.endsWith('/index')) {
      errors.push(
        `${REDIRECTS}:${lineNo} — 200-rewrite to "${to}". Pages strips \`.html\`/\`/index\` ` +
          `from the target, so this rule is either dropped as an infinite loop (splat rules) ` +
          `or 308-redirects instead of rewriting. No rewrite to /index.html can work: "${line}"`,
      );
    }

    // A 200-rewrite outranks static-asset serving, so a catch-all serves the
    // SPA shell for /robots.txt and every hashed /assets/**.{js,css} too.
    if (from === '/*' || from === '/:splat') {
      errors.push(
        `${REDIRECTS}:${lineNo} — catch-all 200-rewrite "${line}". 200-rewrites take ` +
          `precedence over static assets, so this serves the SPA HTML for /robots.txt and ` +
          `every hashed /assets/**.{js,css}, breaking MIME checks. SPA fallback is handled ` +
          `by Pages' built-in no-404.html behaviour instead.`,
      );
    }

    if (from === to) {
      errors.push(
        `${REDIRECTS}:${lineNo} — identity rewrite "${line}" creates an infinite rewrite ` +
          `loop that aborts rule parsing for the whole file.`,
      );
    }
  }
});

// ------------------------------------------ _redirects vs. the SPA route table
//
// A _redirects rule runs at the edge, BEFORE React ever mounts, so any rule
// matching a real SPA route makes that route unreachable in production while
// staying perfectly healthy in dev and in `vite preview` (neither reads this
// file). `/cities/compare` was dead this way: the plural-alias rule
// `/cities/:slug -> /city/:slug` swallowed it, and the edge then hard-404'd
// /city/compare as a missing city row.
//
// Shadowing is legitimate in exactly one case — the route element is itself a
// redirect to the same place, which is the documented "pair every _redirects
// rule with a React Router route" convention (it keeps the path working where
// _redirects is inert). A route that renders a real page is always a bug.
const ROUTES_TSX = 'src/routes.tsx';

const ruleToRegExp = (from) =>
  new RegExp(
    `^${from
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/:[A-Za-z_]\w*/g, '[^/]+')}$`,
  );

if (existsSync(ROUTES_TSX)) {
  const routesSrc = readFileSync(ROUTES_TSX, 'utf8');

  // path="foo/bar" ... element={<Component — concrete paths only (a route with
  // a :param or a splat cannot be compared to a literal rule this way).
  const spaRoutes = [];
  for (const m of routesSrc.matchAll(/path="([^"]+)"/g)) {
    const path = m[1];
    if (path === '' || path === '*' || /[:*]/.test(path)) continue;
    const element = routesSrc.slice(m.index, m.index + 400).match(/element=\{<(\w+)/)?.[1] ?? '';
    spaRoutes.push({ path: `/${path.replace(/^\//, '')}`, element });
  }

  const rules = lines
    .map((raw, i) => ({ line: raw.replace(/#.*$/, '').trim(), lineNo: i + 1 }))
    .filter(({ line }) => line)
    .map(({ line, lineNo }) => {
      const [from, to] = line.split(/\s+/);
      return { from, to, lineNo, line };
    })
    .filter((r) => r.from && r.to);

  for (const route of spaRoutes) {
    // Cloudflare evaluates _redirects top-down, first match wins — only the
    // first matching rule can ever affect this path.
    const hit = rules.find((r) => ruleToRegExp(r.from).test(route.path));
    if (!hit) continue;
    if (/Redirect|Navigate/.test(route.element)) continue;
    errors.push(
      `${REDIRECTS}:${hit.lineNo} — "${hit.line}" matches the real SPA route ` +
        `"${route.path}" (renders <${route.element || '?'} />). The edge redirects it before ` +
        `React runs, so the page is unreachable in production while still working in dev ` +
        `and \`vite preview\`. Either move the route out from under the rule, or make it a ` +
        `redirect element if the rule is what you actually want.`,
    );
  }
}

if (dynamicCount > MAX_DYNAMIC_RULES) {
  errors.push(
    `${REDIRECTS} has ${dynamicCount} dynamic rules (splat or :placeholder); Cloudflare ` +
      `Pages caps them at ${MAX_DYNAMIC_RULES} and drops the rest without an error.`,
  );
} else if (dynamicCount > MAX_DYNAMIC_RULES * 0.8) {
  warnings.push(
    `${REDIRECTS} has ${dynamicCount} dynamic rules, close to Cloudflare's ${MAX_DYNAMIC_RULES} cap.`,
  );
}

const rulesBeyondProjectLimit = redirectRules.slice(MAX_EFFECTIVE_REDIRECT_RULES);
const unsupportedLateRules = rulesBeyondProjectLimit.filter(
  ({ from }) => !/^\/tags\/[a-z0-9-]+$/.test(from),
);
if (unsupportedLateRules.length) {
  for (const rule of unsupportedLateRules) {
    errors.push(
      `${REDIRECTS}:${rule.lineNo} — rule ${rule.from} is after this Pages project's measured ` +
        `${MAX_EFFECTIVE_REDIRECT_RULES}-rule boundary and has no middleware fallback. Move it ` +
        `before the place-tag block or implement an edge fallback.`,
    );
  }
}
if (rulesBeyondProjectLimit.length) {
  const middlewareSource = readFileSync('functions/_middleware.ts', 'utf8');
  if (!middlewareSource.includes('placeTagEdgeLocation(basePath, locale, DEFAULT_LOCALE')) {
    errors.push(
      `${REDIRECTS} has ${rulesBeyondProjectLimit.length} place-tag rule(s) beyond the measured ` +
        `${MAX_EFFECTIVE_REDIRECT_RULES}-rule boundary, but the shared middleware fallback is missing.`,
    );
  }
}

// -------------------------------------------------------------- _routes.json

let routeRuleCount = 0;

if (!existsSync(ROUTES)) {
  errors.push(
    `${ROUTES} is missing. Without it wrangler must generate the routing config, and it ` +
      `reads the generated file inside a bare \`catch {}\` — when that yields nothing the ` +
      `Functions bundle ships with no routes and Cloudflare never invokes it, so every ` +
      `Pages Function 404s on a green deploy. Ship the file explicitly.`,
  );
} else {
  let routes;
  try {
    routes = JSON.parse(readFileSync(ROUTES, 'utf8'));
  } catch (e) {
    errors.push(`${ROUTES} is not valid JSON: ${e.message}`);
  }

  if (routes) {
    const include = Array.isArray(routes.include) ? routes.include : null;
    const exclude = Array.isArray(routes.exclude) ? routes.exclude : [];

    if (routes.version !== ROUTES_SPEC_VERSION) {
      errors.push(`${ROUTES} — version must be ${ROUTES_SPEC_VERSION}, got ${routes.version}.`);
    }
    if (!include || include.length === 0) {
      errors.push(`${ROUTES} — must have at least one include rule, or Functions never run.`);
    }

    const all = [...(include ?? []), ...exclude];
    routeRuleCount = all.length;

    for (const rule of all) {
      if (typeof rule !== 'string' || !rule.startsWith('/')) {
        errors.push(
          `${ROUTES} — every rule must be a string starting with '/': ${JSON.stringify(rule)}`,
        );
      } else if (rule.length > MAX_ROUTES_RULE_LENGTH) {
        errors.push(
          `${ROUTES} — rule "${rule}" is ${rule.length} chars, over Cloudflare's ` +
            `${MAX_ROUTES_RULE_LENGTH}-character limit.`,
        );
      }
    }

    if (routeRuleCount > MAX_ROUTES_RULES) {
      errors.push(
        `${ROUTES} — ${routeRuleCount} include+exclude rules, over Cloudflare's ` +
          `${MAX_ROUTES_RULES} limit.`,
      );
    }

    // functions/_middleware.ts inspects /assets/ responses to turn a SPA-fallback
    // HTML answer for a hashed chunk into a real 404. Excluding those paths puts
    // that protection back to sleep, so say so rather than let it pass quietly.
    for (const rule of exclude) {
      if (typeof rule === 'string' && /^\/assets\//.test(rule)) {
        warnings.push(
          `${ROUTES} — exclude "${rule}" stops functions/_middleware.ts seeing /assets/ ` +
            `responses; the nested asset 404 file is the static fallback guard.`,
        );
      }
    }
  }
}

// The inline blank-page guard in index.html. With /assets/ excluded from
// _routes.json the middleware's synthetic-404 never runs at the edge, so a
// document that outlived its chunks gets 200 text/html for a module script and
// the entry graph dies before any bundled code executes — #root stays empty.
//
// src/main.tsx's `vite:preloadError` handler cannot cover this: it is itself
// inside the failed graph. Reproduced 2026-08-02 against a Pages-mimicking
// server — blank page, one navigation, gate never armed. The recovery has to be
// a classic inline script, and it has to come BEFORE the module entry or it
// misses the error it exists to catch.
if (!existsSync(INDEX_HTML)) {
  errors.push(`${INDEX_HTML} is missing.`);
} else {
  const html = readFileSync(INDEX_HTML, 'utf8');
  const guardAt = html.indexOf(BLANK_PAGE_GUARD_MARKER);
  const moduleAt = html.search(/<script[^>]*type="module"/);

  if (guardAt === -1) {
    errors.push(
      `${INDEX_HTML} — the inline blank-page guard is gone (no "${BLANK_PAGE_GUARD_MARKER}"). ` +
        `A stale cached document would render an empty #root with no way to recover.`,
    );
  } else if (!/addEventListener\(\s*['"]error['"]/.test(html)) {
    errors.push(
      `${INDEX_HTML} — the blank-page guard no longer listens for 'error'. Resource load ` +
        `failures do not bubble, so it must be a capture-phase window 'error' listener.`,
    );
  } else if (moduleAt !== -1 && guardAt > moduleAt) {
    errors.push(
      `${INDEX_HTML} — the blank-page guard must come BEFORE the module entry, otherwise ` +
        `the entry can fail before the listener is registered.`,
    );
  }
}

for (const w of warnings) console.warn(`::warning::${w}`);

if (errors.length) {
  for (const e of errors) console.error(`::error::${e}`);
  console.error(`\nPages routing check FAILED (${errors.length} problem(s)).`);
  process.exit(1);
}

console.log(
  `Pages routing OK (_redirects: ${redirectRules.length} total / ${dynamicCount} dynamic rules, no catch-all; ` +
    `_routes.json: ${routeRuleCount} rule(s); no 404.html, so Pages' built-in SPA fallback serves index.html).`,
);
