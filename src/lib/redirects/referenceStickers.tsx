import { renderToStaticMarkup } from 'react-dom/server';
import { FlagArtwork } from '@/components/tags/FlagSwatch';
import { HankyPocket, type PocketSide } from '@/components/tags/HankyPocket';
import type { PrideFlag, HankyCodeEntry } from '@/lib/flags';
import { PRINT } from '@/theme/printPalette';

export interface ReferenceSticker {
  id: string;
  name: string;
  artwork: string;
  detail?: string;
  convention?: string;
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

export function flagSticker(flag: PrideFlag): ReferenceSticker {
  return {
    id: `flag-${flag.id}`,
    name: flag.nameEn,
    artwork: renderToStaticMarkup(
      <svg viewBox="0 0 500 300" xmlns="http://www.w3.org/2000/svg">
        <FlagArtwork flag={flag} />
      </svg>,
    ),
  };
}

export function hankySticker(entry: HankyCodeEntry, side: PocketSide = 'both'): ReferenceSticker {
  return {
    id: `hanky-${entry.id}`,
    name: entry.colorEn,
    artwork: renderToStaticMarkup(<HankyPocket color={entry.hex} side={side} size={100} />),
    detail: entry.meaningEn,
    convention:
      side === 'left'
        ? 'Left pocket · giving'
        : side === 'right'
          ? 'Right pocket · receiving'
          : 'Left: giving · Right: receiving',
  };
}

export function buildReferenceStickerDocument(opts: {
  stickers: readonly ReferenceSticker[];
  output: 'single' | 'sheet';
  origin: string;
  nonce?: string;
}) {
  if (!opts.stickers.length) throw new Error('Select at least one sticker.');
  const pieces = opts.stickers.map(
    (sticker) => `<section class="sticker" data-sticker-id="${escape(sticker.id)}">
    <div class="artwork ${sticker.detail ? 'hanky' : 'flag'}">${sticker.artwork}</div>
    <h1>${escape(sticker.name)}</h1>
    ${sticker.detail ? `<p>${escape(sticker.detail)}</p>` : ''}
    ${sticker.convention ? `<small>${escape(sticker.convention)}</small>` : ''}
    <div class="brand">queer.guide</div></section>`,
  );
  const pages: string[] = [];
  const count = opts.output === 'sheet' ? 15 : 1;
  for (let i = 0; i < pieces.length; i += count)
    pages.push(`<div class="page">${pieces.slice(i, i + count).join('')}</div>`);
  const nonce = opts.nonce ? ` nonce="${escape(opts.nonce)}"` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>queer.guide stickers</title><style${nonce}>
@font-face{font-family:Anton;src:url(${opts.origin}/fonts/anton/anton-latin-wght-normal.woff2)}
@font-face{font-family:SG;font-weight:300 700;src:url(${opts.origin}/fonts/space-grotesk/space-grotesk-latin-wght-normal.woff2)}
@page{size:${opts.output === 'sheet' ? '210mm 297mm' : '52mm 52mm'};margin:0}
*{box-sizing:border-box;margin:0}
body{font-family:SG,sans-serif;color:${PRINT.ink};background:${PRINT.paper};-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{break-after:page;overflow:hidden;${opts.output === 'sheet' ? 'width:210mm;height:297mm;display:grid;grid-template-columns:repeat(3,50mm);grid-auto-rows:50mm;gap:6mm 10mm;justify-content:center;align-content:center' : 'width:52mm;height:52mm;padding:1mm'}}
.page:last-child{break-after:auto}
.sticker{width:50mm;height:50mm;padding:4mm;display:flex;flex-direction:column;align-items:center;text-align:center;background:${PRINT.paper};overflow:hidden;${opts.output === 'sheet' ? `outline:.2mm dashed ${PRINT.cutLine}` : ''}}
.artwork{flex:none;width:42mm;height:25.2mm;margin-bottom:1.4mm}
.artwork svg{display:block;width:100%;height:100%}
.hanky{width:23mm;height:21.85mm;margin-bottom:.8mm}
h1{font-size:8pt;font-weight:700;line-height:1.1;overflow-wrap:anywhere}
p{font-size:7pt;line-height:1.15;margin-top:.7mm}
small{font-size:6pt;line-height:1.15;margin-top:.7mm}
.brand{margin-top:auto;font-family:Anton;font-size:12pt;line-height:1}
</style></head><body>${pages.join('')}</body></html>`;
}
