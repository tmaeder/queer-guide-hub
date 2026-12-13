// One-shot: regenerate the app icons + OG image from the brand SVGs.
// Usage: node scripts/generate-brand-assets.mjs
//
// Rasterises with playwright (already a devDependency for e2e) rather than
// sharp, which was never installed here.
//
// Sources (docs/brand/logo/ holds the masters; brandAssetSync.test.ts pins them):
//   - public/favicon.svg          small-size cut, used for the 48 and 72 px icons
//                                 and favicon.ico (no gaps, wider bands)
//   - never-straight.svg          the full mark, used for 96 px and up
//   - lockup.svg                  mark + wordmark, outlined, for the OG image
import { readFile, writeFile, rm } from 'node:fs/promises';
import { chromium } from 'playwright';

const PAPER = '#FAFAF5';

// Fall back to the installed Chrome when Playwright's own browser is not downloaded.
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }));

/** Rasterise `html` at exactly width×height and write it to `out`. */
async function shoot(html, width, height, out) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<style>html,body{margin:0;padding:0;background:${PAPER}}</style>${html}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out });
  await page.close();
}

// ---- app icons -------------------------------------------------------------
// `pad` widens the viewBox; the maskable variants need the whole mark inside the
// platform's safe circle (diameter 80% of the tile): pad 0.4 puts the mark's
// diagonal at ~76%.
const smallSvg = await readFile('public/favicon.svg', 'utf8');
const fullSvg = await readFile('docs/brand/logo/never-straight.svg', 'utf8');

function icon(size, pad = 0) {
  const src = size < 96 ? smallSvg : fullSvg;
  const [vx, vy, vw, vh] = src
    .match(/viewBox="([^"]+)"/)[1]
    .split(/\s+/)
    .map(Number);
  const box = `${vx - (vw * pad) / 2} ${vy - (vh * pad) / 2} ${vw * (1 + pad)} ${vh * (1 + pad)}`;
  // Small cut runs edge to edge; give it a little air so it does not touch the tile.
  const p = size < 96 ? 0.08 : 0;
  const b2 = pad
    ? box
    : `${vx - (vw * p) / 2} ${vy - (vh * p) / 2} ${vw * (1 + p)} ${vh * (1 + p)}`;
  // Keep only the <svg> element: slicing drops the favicon's leading comment
  // without a regex "sanitiser" (the input is our own file, not user HTML).
  return src
    .slice(src.indexOf('<svg'))
    .replace(/viewBox="[^"]+"/, `viewBox="${b2}" width="${size}" height="${size}"`);
}

for (const size of [48, 72, 96, 128, 144, 152, 180, 192, 384, 512]) {
  await shoot(icon(size), size, size, `public/icons/icon-${size}.png`);
}
for (const size of [192, 384, 512]) {
  await shoot(icon(size, 0.4), size, size, `public/icons/maskable-${size}.png`);
}

// ---- favicon.ico -----------------------------------------------------------
// Legacy fallback for clients that ignore the SVG <link>. A single-image ICO
// is a 22-byte header wrapped around a PNG payload, so no encoder is needed —
// and without this the .ico kept the pre-rebrand mark forever.
await shoot(icon(32), 32, 32, 'scripts/.ico-tmp.png');
const png = await readFile('scripts/.ico-tmp.png');
const header = Buffer.alloc(22);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(1, 4); // one image
header.writeUInt8(32, 6); // width
header.writeUInt8(32, 7); // height
header.writeUInt16LE(1, 10); // colour planes
header.writeUInt16LE(32, 12); // bits per pixel
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(header.length, 18);
await writeFile('public/favicon.ico', Buffer.concat([header, png]));
await rm('scripts/.ico-tmp.png');

// ---- OG image --------------------------------------------------------------
// The lockup is outlined (no font needed), centred on paper.
const lockupSvg = (await readFile('docs/brand/logo/lockup.svg', 'utf8')).replace(
  /<svg /,
  '<svg width="900" ',
);
await shoot(
  `<div style="width:1200px;height:630px;display:flex;align-items:center;justify-content:center">${lockupSvg}</div>`,
  1200,
  630,
  'public/images/og-image.png',
);

await browser.close();
console.log('done');
