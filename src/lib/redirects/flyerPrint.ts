// Print documents for flyers, stickers and posters. Each document is a
// standalone HTML page printed through a hidden iframe; its colours are fixed
// print colours (src/theme/printPalette.ts), independent of the admin theme.
import { PRINT } from '@/theme/printPalette';
import { FLYER_COPY, FLYER_TRACK, type FlyerDesign, type FlyerKind, type FlyerLang } from './flyer';

export interface PrintOutput {
  id: string;
  label: string;
}

/** What each kind can be printed as: a sheet for home printers and a print-shop file. */
export const PRINT_OUTPUTS: Record<FlyerKind, PrintOutput[]> = {
  'flyer-a6': [
    { id: 'sheet', label: 'A4 sheet, 4 per page' },
    { id: 'single', label: 'A6 with bleed' },
  ],
  'flyer-dl': [
    { id: 'sheet', label: 'A4 landscape, 3 per page' },
    { id: 'single', label: 'DL with bleed' },
  ],
  'sticker-round': [
    { id: 'sheet', label: 'A4 sheet, 12 per page' },
    { id: 'single', label: 'Single with bleed' },
  ],
  'sticker-square': [
    { id: 'sheet', label: 'A4 sheet, 15 per page' },
    { id: 'single', label: 'Single with bleed' },
  ],
  poster: [
    { id: 'a3', label: 'A3 poster' },
    { id: 'a2', label: 'A2 poster' },
  ],
};

interface PieceInput {
  design: FlyerDesign;
  lang: FlyerLang;
  qrSvg: string;
  shownUrl: string;
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

const BUNDLE = [PRINT.track.pink, PRINT.track.blue, PRINT.track.green, PRINT.track.yellow];

/**
 * The subway line across the top of a piece, with one station. Pride draws the
 * four tracks as a bundle, the one design where all four belong together.
 */
function trackLine(
  design: FlyerDesign,
  box: { w: number; h: number },
  d: string,
  station: { x: number; y: number; r: number },
  stroke: number,
) {
  const colours = design === 'pride' ? BUNDLE : [FLYER_TRACK[design]];
  // A bundle of four full-width lines would run into the wordmark; thinner
  // strokes keep the same footprint as one line plus a little.
  const width = design === 'pride' ? stroke * 0.62 : stroke;
  const lines = colours
    .map(
      (colour, i) =>
        `<path d="${d}" transform="translate(0 ${-i * width * 0.95})" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`,
    )
    .join('');
  return `<svg class="track" viewBox="0 0 ${box.w} ${box.h}" preserveAspectRatio="none" aria-hidden="true">${lines}<circle cx="${station.x}" cy="${station.y}" r="${station.r}" fill="${PRINT.paper}" stroke="${PRINT.ink}" stroke-width="${stroke * 0.32}"/></svg>`;
}

function qrPlate(design: FlyerDesign, qrSvg: string) {
  return `<div class="qr" style="border-color:${FLYER_TRACK[design]}">${qrSvg}</div>`;
}

function flyerA6({ design, lang, qrSvg, shownUrl }: PieceInput) {
  const copy = FLYER_COPY[lang][design];
  return `<section class="a6">
${trackLine(design, { w: 105, h: 60 }, 'M-5 30 C 35 30, 48 28, 64 15 S 92 5, 110 5', { x: 64, y: 15, r: 4.2 }, 5)}
<div class="wordmark">queer.guide</div>
<div class="kicker">${escape(copy.kicker)}</div>
<h1>${escape(copy.head)}</h1>
<p>${escape(copy.body)}</p>
<div class="qrrow">${qrPlate(design, qrSvg)}
<div class="cta"><span class="scan">${FLYER_COPY[lang].scan}</span><span class="link">${escape(shownUrl)}</span></div></div>
</section>`;
}

function flyerDl({ design, lang, qrSvg, shownUrl }: PieceInput) {
  const copy = FLYER_COPY[lang][design];
  return `<section class="dl">
${trackLine(design, { w: 99, h: 70 }, 'M-5 36 C 30 36, 44 32, 60 18 S 88 6, 104 6', { x: 60, y: 18, r: 4.2 }, 5)}
<div class="wordmark">queer.guide</div>
<div class="kicker">${escape(copy.kicker)}</div>
<h1>${escape(copy.head)}</h1>
<p>${escape(copy.body)}</p>
<div class="dl-qr">${qrPlate(design, qrSvg)}
<span class="scan">${FLYER_COPY[lang].scan}</span><span class="link">${escape(shownUrl)}</span></div>
</section>`;
}

function ringBackground(design: FlyerDesign) {
  return design === 'pride'
    ? `conic-gradient(${BUNDLE.map((c, i) => `${c} ${i * 25}% ${(i + 1) * 25}%`).join(', ')})`
    : FLYER_TRACK[design];
}

function stickerRound({ design, lang, qrSvg }: PieceInput) {
  return `<section class="round" style="background:${ringBackground(design)}"><div class="inner">
<span class="wordmark">queer.guide</span>
<div class="qr-bare">${qrSvg}</div>
<span class="head">${escape(FLYER_COPY[lang][design].head)}</span>
</div></section>`;
}

function stickerSquare({ design, lang, qrSvg }: PieceInput) {
  const band =
    design === 'pride'
      ? `background:linear-gradient(to bottom, ${BUNDLE.map((c, i) => `${c} ${i * 25}% ${(i + 1) * 25}%`).join(', ')})`
      : `background:${FLYER_TRACK[design]}`;
  return `<section class="square">
<div class="band" style="${band}"><span>queer.guide</span></div>
<div class="qr-bare">${qrSvg}</div>
<span class="head">${escape(FLYER_COPY[lang][design].head)}</span>
</section>`;
}

function poster({ design, lang, qrSvg, shownUrl }: PieceInput) {
  const copy = FLYER_COPY[lang][design];
  return `<section class="poster">
${trackLine(design, { w: 297, h: 170 }, 'M-10 86 C 100 86, 136 80, 182 42 S 262 14, 310 14', { x: 182, y: 42, r: 11 }, 14)}
<div class="wordmark">queer.guide</div>
<div class="kicker">${escape(copy.kicker)}</div>
<h1>${escape(copy.head)}</h1>
<p>${escape(copy.body)}</p>
<div class="qrrow">${qrPlate(design, qrSvg)}
<div class="cta"><span class="scan">${FLYER_COPY[lang].scan}</span><span class="link">${escape(shownUrl)}</span></div></div>
</section>`;
}

const PIECE: Record<FlyerKind, (input: PieceInput) => string> = {
  'flyer-a6': flyerA6,
  'flyer-dl': flyerDl,
  'sticker-round': stickerRound,
  'sticker-square': stickerSquare,
  poster,
};

/** Page size and the arrangement of pieces on it, per kind and output. */
function layout(kind: FlyerKind, output: string, piece: string, design: FlyerDesign) {
  switch (kind) {
    case 'flyer-a6':
      return output === 'sheet'
        ? { page: '210mm 297mm', body: `<div class="sheet sheet-a6">${piece.repeat(4)}</div>` }
        : { page: '111mm 154mm', body: `<div class="bleed">${piece}</div>` };
    case 'flyer-dl':
      return output === 'sheet'
        ? { page: '297mm 210mm', body: `<div class="sheet sheet-dl">${piece.repeat(3)}</div>` }
        : { page: '105mm 216mm', body: `<div class="bleed">${piece}</div>` };
    case 'sticker-round':
      return output === 'sheet'
        ? { page: '210mm 297mm', body: `<div class="stickers rounds">${piece.repeat(12)}</div>` }
        : {
            page: '64mm 64mm',
            body: `<div class="bleed bleed-round" style="background:${ringBackground(design)}">${piece}</div>`,
          };
    case 'sticker-square':
      return output === 'sheet'
        ? { page: '210mm 297mm', body: `<div class="stickers squares">${piece.repeat(15)}</div>` }
        : { page: '54mm 54mm', body: `<div class="bleed bleed-square">${piece}</div>` };
    case 'poster':
      return output === 'a2'
        ? { page: '420mm 594mm', body: `<div class="a2">${piece}</div>` }
        : { page: '297mm 420mm', body: piece };
  }
}

const css = (fonts: string, page: string) => `
@font-face{font-family:Anton;src:url(${fonts}/anton/anton-latin-wght-normal.woff2) format('woff2')}
@font-face{font-family:Anton;src:url(${fonts}/anton/anton-latin-ext-wght-normal.woff2) format('woff2');unicode-range:U+0100-024F}
@font-face{font-family:SG;font-weight:300 700;src:url(${fonts}/space-grotesk/space-grotesk-latin-wght-normal.woff2) format('woff2')}
@font-face{font-family:SG;font-weight:300 700;src:url(${fonts}/space-grotesk/space-grotesk-latin-ext-wght-normal.woff2) format('woff2');unicode-range:U+0100-024F}
@page{size:${page};margin:0}
*{box-sizing:border-box;margin:0}
html,body{background:${PRINT.paper}}
body{font-family:SG,sans-serif;color:${PRINT.ink};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.track{position:absolute;left:0;top:0}
.wordmark{position:relative;font-family:Anton;line-height:1}
h1{font-family:Anton;font-weight:400;line-height:.92}
.kicker,.scan{font-weight:700;text-transform:uppercase;letter-spacing:.12em}
.link{font-family:Anton;line-height:1.1;overflow-wrap:anywhere}
.qr{flex:none;background:${PRINT.qrPlate};border-style:solid}
.qr svg,.qr-bare svg{display:block;width:100%;height:100%}
.qrrow{margin-top:auto;display:flex;align-items:flex-end}
.cta{min-width:0;display:flex;flex-direction:column}
.bleed{padding:3mm;background:${PRINT.paper}}
.sheet{position:relative;display:grid}
.sheet::before,.sheet::after{content:"";position:absolute;z-index:1;border:0 dashed ${PRINT.cutLine}}

/* A6 flyer, 105 x 148.5 */
.a6{position:relative;width:105mm;height:148.5mm;background:${PRINT.paper};padding:9mm 9mm 8mm;display:flex;flex-direction:column;overflow:hidden}
.a6 .track{width:105mm;height:60mm}
.a6 .wordmark{font-size:20pt}
.a6 .kicker{margin-top:22mm;font-size:8pt}
.a6 h1{font-size:44pt;margin-top:2mm}
.a6 p{font-size:11.5pt;line-height:1.35;margin-top:5mm;max-width:84mm}
.a6 .qrrow{gap:5mm}
.a6 .qr{width:38mm;height:38mm;padding:2mm;border-width:1.5mm;border-radius:3mm}
.a6 .cta{gap:1mm;padding-bottom:1mm}
.a6 .scan{font-size:8pt}
.a6 .link{font-size:12pt}
.sheet-a6{width:210mm;height:297mm;grid-template-columns:105mm 105mm;grid-template-rows:148.5mm 148.5mm}
.sheet-a6::before{left:105mm;top:0;bottom:0;border-left-width:.2mm}
.sheet-a6::after{top:148.5mm;left:0;right:0;border-top-width:.2mm}

/* DL flyer, 99 x 210 */
.dl{position:relative;width:99mm;height:210mm;background:${PRINT.paper};padding:10mm 9mm 9mm;display:flex;flex-direction:column;overflow:hidden}
.dl .track{width:99mm;height:70mm}
.dl .wordmark{font-size:20pt}
.dl .kicker{margin-top:36mm;font-size:9pt}
.dl h1{font-size:50pt;margin-top:3mm}
.dl p{font-size:13pt;line-height:1.4;margin-top:7mm}
.dl-qr{margin-top:auto;display:flex;flex-direction:column;align-items:flex-start;gap:1.5mm}
.dl .qr{width:54mm;height:54mm;padding:3mm;border-width:1.6mm;border-radius:3.5mm;margin-bottom:2mm}
.dl .scan{font-size:8pt}
.dl .link{font-size:14pt}
.sheet-dl{width:297mm;height:210mm;grid-template-columns:99mm 99mm 99mm}
.sheet-dl::before{left:99mm;width:99mm;top:0;bottom:0;border-left-width:.2mm;border-right-width:.2mm}
.sheet-dl::after{display:none}

/* Round sticker, 60 mm; the ring's outer edge is the cut line */
.round{width:60mm;height:60mm;border-radius:50%;padding:3.2mm;overflow:hidden}
.round .inner{width:100%;height:100%;border-radius:50%;background:${PRINT.paper};border:.35mm solid ${PRINT.ink};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.4mm}
.round .wordmark{font-size:11pt}
.round .qr-bare{width:28mm;height:28mm;background:${PRINT.qrPlate}}
.round .head{font-family:Anton;font-size:8.5pt;line-height:1;text-align:center;max-width:40mm}
.rounds{width:210mm;height:297mm;display:grid;grid-template-columns:repeat(3,60mm);grid-auto-rows:60mm;gap:8mm 9mm;justify-content:center;align-content:center}
.bleed-round{width:64mm;height:64mm;padding:2mm}

/* Square sticker, 50 mm */
.square{width:50mm;height:50mm;background:${PRINT.paper};display:flex;flex-direction:column;align-items:center;overflow:hidden;border:.3mm solid ${PRINT.cutLine}}
.square .band{align-self:stretch;height:9mm;display:flex;align-items:center;justify-content:center;border-bottom:.35mm solid ${PRINT.ink}}
.square .band span{font-family:Anton;font-size:11pt;line-height:1;color:${PRINT.ink}}
.square .qr-bare{width:31mm;height:31mm;margin-top:1.8mm;background:${PRINT.qrPlate}}
.square .head{font-family:Anton;font-size:8pt;line-height:1;margin-top:1.2mm;text-align:center}
.squares{width:210mm;height:297mm;display:grid;grid-template-columns:repeat(3,50mm);grid-auto-rows:50mm;gap:6mm 10mm;justify-content:center;align-content:center}
.bleed-square{width:54mm;height:54mm;padding:2mm}
.bleed-square .square{border:0}

/* Poster, A3 297 x 420; A2 is the same page scaled by the A-series ratio */
.poster{position:relative;width:297mm;height:420mm;background:${PRINT.paper};padding:22mm 22mm 20mm;display:flex;flex-direction:column;overflow:hidden}
.poster .track{width:297mm;height:170mm}
.poster .wordmark{font-size:44pt}
.poster .kicker{margin-top:66mm;font-size:18pt}
.poster h1{font-size:140pt;margin-top:6mm}
.poster p{font-size:28pt;line-height:1.3;margin-top:12mm;max-width:235mm}
.poster .qrrow{gap:12mm}
.poster .qr{width:110mm;height:110mm;padding:6mm;border-width:4mm;border-radius:9mm}
.poster .cta{gap:3mm;padding-bottom:3mm}
.poster .scan{font-size:18pt}
.poster .link{font-size:34pt}
.a2{width:420mm;height:594mm;overflow:hidden}
.a2 .poster{transform:scale(1.41414);transform-origin:0 0}
`;

/**
 * A complete print document for one kind and output. `nonce` is required in
 * production, where the page CSP only admits nonced style blocks, and the
 * print iframe inherits that policy.
 */
export function buildFlyerDocument(opts: {
  design: FlyerDesign;
  lang: FlyerLang;
  kind: FlyerKind;
  output: string;
  qrSvg: string;
  shortUrl: string;
  origin: string;
  nonce?: string;
}) {
  const shownUrl = opts.shortUrl.replace(/^https?:\/\//, '').replace(/\?.*$/, '');
  const piece = PIECE[opts.kind]({ ...opts, shownUrl });
  const { page, body } = layout(opts.kind, opts.output, piece, opts.design);
  const nonce = opts.nonce ? ` nonce="${escape(opts.nonce)}"` : '';
  return `<!doctype html><html lang="${opts.lang}"><head><meta charset="utf-8"><title>queer.guide print</title><style${nonce}>${css(`${opts.origin}/fonts`, page)}</style></head><body>${body}</body></html>`;
}

/** Page size in millimetres, for previews. */
export function printPageSize(kind: FlyerKind, output: string): { w: number; h: number } {
  const [w, h] = layout(kind, output, '', 'main')
    .page.split(' ')
    .map((v) => parseFloat(v));
  return { w, h };
}

/** Print through a hidden same-origin iframe: no popup, and the user saves it as PDF. */
export async function printFlyerDocument(html: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  try {
    await new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.srcdoc = html;
    });
    const win = frame.contentWindow;
    if (!win) throw new Error('Printing is unavailable in this browser.');
    // Webfonts load lazily; ask for both faces so print never falls back.
    await Promise.all([
      win.document.fonts.load('44pt Anton'),
      win.document.fonts.load('700 11pt SG'),
    ]);
    win.focus();
    win.print();
  } finally {
    // Some browsers return from print() before the dialog closes; give them time.
    setTimeout(() => frame.remove(), 60_000);
  }
}
