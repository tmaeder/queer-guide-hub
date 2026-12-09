/**
 * Inbound mail attachments: which files get stored, and how.
 *
 * Attachments come from strangers (the address is guessable), so a file is
 * stored only when ALL hold: its extension is on the allowlist, its first
 * bytes match that type, it fits the per-file / per-email / per-owner caps.
 * The stored content type comes from the extension, never from the sender's
 * declared MIME type. Everything else keeps metadata only.
 *
 * No malware scan: nothing runs one inside Workers, and handing private mail
 * to a third-party scanner leaks it. The allowlist (no executables, archives,
 * HTML, SVG or macro-capable Office formats), the magic-byte check and
 * download-only delivery (Content-Disposition: attachment, nosniff, CSP
 * sandbox, owner-only expiring links) are the controls instead.
 */

export const ATTACHMENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  ics: 'text/calendar',
  txt: 'text/plain',
  csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export interface AttachmentCaps {
  maxFileBytes: number;
  maxEmailBytes: number;
  maxFiles: number;
  /** Bytes the owner may still store in the current 24h window. */
  budgetBytes: number;
}

export const DEFAULT_CAPS: Omit<AttachmentCaps, 'budgetBytes'> = {
  maxFileBytes: 4 * 1024 * 1024,
  maxEmailBytes: 5 * 1024 * 1024,
  maxFiles: 10,
};
export const DAILY_OWNER_BYTES = 100 * 1024 * 1024;

export interface InboundAttachment {
  filename?: string | null;
  mimeType?: string | null;
  content: ArrayBuffer | Uint8Array | string;
}

export interface StorePlan {
  index: number;
  bytes: Uint8Array;
  contentType: string;
  filename: string;
}

export function toBytes(content: InboundAttachment['content']): Uint8Array {
  if (typeof content === 'string') return new TextEncoder().encode(content);
  return content instanceof Uint8Array ? content : new Uint8Array(content);
}

const startsWith = (b: Uint8Array, sig: number[], at = 0) =>
  b.length >= at + sig.length && sig.every((v, i) => b[at + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

function isPlainText(b: Uint8Array): boolean {
  const head = b.subarray(0, 8192);
  if (head.includes(0)) return false;
  try {
    // stream: a multi-byte character cut at the 8 KB boundary is not an error.
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(head, { stream: true });
    return true;
  } catch {
    return false;
  }
}

/** Allowed content type for this file, or null when it must not be stored. */
export function classifyAttachment(filename: string | null | undefined, bytes: Uint8Array): string | null {
  const ext = (filename ?? '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const type = ext ? ATTACHMENT_TYPES[ext] : undefined;
  if (!type || bytes.length === 0) return null;
  let ok: boolean;
  switch (ext) {
    case 'pdf':
      ok = startsWith(bytes, ascii('%PDF-'));
      break;
    case 'png':
      ok = startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      break;
    case 'jpg':
    case 'jpeg':
      ok = startsWith(bytes, [0xff, 0xd8, 0xff]);
      break;
    case 'gif':
      ok = startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'));
      break;
    case 'webp':
      ok = startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8);
      break;
    case 'heic':
    case 'heif':
      ok = startsWith(bytes, ascii('ftyp'), 4);
      break;
    case 'docx':
    case 'xlsx':
    case 'pptx':
      ok = startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]);
      break;
    case 'ics': {
      ok = isPlainText(bytes) && /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(new TextDecoder().decode(bytes.subarray(0, 256)));
      break;
    }
    default:
      ok = isPlainText(bytes);
  }
  return ok ? type : null;
}

/** Filename safe for storage and a Content-Disposition header. */
export function safeFilename(name: string | null | undefined, fallbackExt: string): string {
  const cleaned = [...(name ?? '')]
    .filter((c) => c.charCodeAt(0) > 31 && c.charCodeAt(0) !== 127 && !'"\\/'.includes(c))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(-150);
  return cleaned || `attachment.${fallbackExt}`;
}

export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/[%;]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/** Which attachments to store, in order, within every cap. */
export function planAttachments(attachments: InboundAttachment[], caps: AttachmentCaps): StorePlan[] {
  const plans: StorePlan[] = [];
  let total = 0;
  attachments.forEach((a, index) => {
    if (plans.length >= caps.maxFiles) return;
    const bytes = toBytes(a.content);
    if (bytes.length > caps.maxFileBytes) return;
    if (total + bytes.length > Math.min(caps.maxEmailBytes, caps.budgetBytes)) return;
    const contentType = classifyAttachment(a.filename, bytes);
    if (!contentType) return;
    const ext = Object.entries(ATTACHMENT_TYPES).find(([, t]) => t === contentType)![0];
    total += bytes.length;
    plans.push({ index, bytes, contentType, filename: safeFilename(a.filename, ext) });
  });
  return plans;
}
