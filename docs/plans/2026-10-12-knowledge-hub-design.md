# Knowledge hub

Approved on 2026-10-12: combine the glossary and personality directory under one Knowledge header and two URL-backed sections, Terms and Personalities.

The existing URLs remain the tab destinations: `/tags` and `/personalities`. Category routes inherit the Terms section. Individual definitions and profiles, filters, query strings, pagination, timeline/map/graph views, and visibility controls keep their existing behavior. Normal browser history and locale prefixes work through localized links.

Use one shared masthead, compact route navigation with visible active state, and the existing paper/ink typography and PageContainer gutters. Keep section-specific summaries and contribution actions below the shared navigation. Loading and error states retain the Knowledge header. The existing glossary navigation intent becomes Knowledge and owns both directories and their detail routes. Its search bias includes terms and personalities.

No data-model or backend changes. Verify navigation ownership, localized section navigation, both existing page contracts, type checking, and desktop/mobile rendering.

## Implementation verification

Implemented the shared `KnowledgeHeader` at the existing `/tags` and `/personalities` routes, including category pages and loading/error states. Main navigation owns both route families under Knowledge; all supported locales have the new shared labels.

Validation: 54 focused tests passed; ESLint, formatting, locale synchronization and duplicate-key checks passed. Browser smoke checks confirmed section switching, Knowledge intent ownership and restoration of an era-filtered URL through Back. Desktop (1440×1000) and mobile (390×844) design review found no material issues in the shared header/navigation extension.

TypeScript validation used the installed TypeScript 5.9.3 compiler, the unchanged `tsconfig.app.json` settings, ambient declarations and `src/test/setup.ts`, with syntactic and semantic diagnostics for all seven changed implementation/test files. It returned zero errors. The full repository ratchet was stopped after exceeding ten minutes and remains unverified. Reproduce the scoped check from the repository root with `node .impeccable/review/knowledge/typecheck.mjs`; its report is `.impeccable/review/knowledge/typecheck.json`.
