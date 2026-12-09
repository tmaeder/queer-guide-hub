import { describe, expect, it, vi } from 'vitest';
import {
  classifyAttachment,
  contentDisposition,
  DEFAULT_CAPS,
  planAttachments,
  safeFilename,
} from '../src/attachments';
import { storeAttachments, sweepAttachments } from '../src/index';
import type { SupabaseClient } from '../src/supabase';

const enc = (s: string) => new TextEncoder().encode(s);
const pdf = (size = 64) => {
  const b = new Uint8Array(size);
  b.set(enc('%PDF-1.7'));
  return b;
};
const caps = { ...DEFAULT_CAPS, budgetBytes: 100 * 1024 * 1024 };

describe('classifyAttachment (allowlist + magic bytes)', () => {
  it('accepts allowed files whose bytes match the extension', () => {
    expect(classifyAttachment('ticket.PDF', pdf())).toBe('application/pdf');
    expect(classifyAttachment('a.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(classifyAttachment('a.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(classifyAttachment('invite.ics', enc('BEGIN:VCALENDAR\r\nEND:VCALENDAR'))).toBe('text/calendar');
    expect(classifyAttachment('notes.txt', enc('héllo'))).toBe('text/plain');
    expect(classifyAttachment('plan.docx', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1]))).toMatch(/wordprocessingml/);
  });

  it('refuses types off the allowlist', () => {
    for (const name of ['page.html', 'logo.svg', 'x.exe', 'a.zip', 'm.docm', 'old.doc', 'x.js', 'noext']) {
      expect(classifyAttachment(name, enc('%PDF-whatever'))).toBeNull();
    }
  });

  it('refuses a file whose bytes contradict its extension', () => {
    expect(classifyAttachment('ticket.pdf', enc('<html><script>'))).toBeNull();
    expect(classifyAttachment('a.png', pdf())).toBeNull();
    expect(classifyAttachment('invite.ics', enc('<html>'))).toBeNull();
    expect(classifyAttachment('notes.txt', new Uint8Array([0x4d, 0x5a, 0, 0]))).toBeNull(); // MZ exe
    expect(classifyAttachment('empty.pdf', new Uint8Array())).toBeNull();
  });
});

describe('planAttachments (caps)', () => {
  it('stores allowed files and skips the rest by index', () => {
    const plans = planAttachments(
      [
        { filename: 'a.pdf', content: pdf() },
        { filename: 'b.exe', content: pdf() },
        { filename: 'c.pdf', content: pdf() },
      ],
      caps,
    );
    expect(plans.map((p) => p.index)).toEqual([0, 2]);
    expect(plans[0]!.contentType).toBe('application/pdf');
  });

  it('enforces the per-file cap', () => {
    const big = pdf(DEFAULT_CAPS.maxFileBytes + 1);
    expect(planAttachments([{ filename: 'big.pdf', content: big }], caps)).toEqual([]);
  });

  it('enforces the per-email cap and the owner budget', () => {
    const three = pdf(2 * 1024 * 1024);
    const files = [1, 2, 3].map((n) => ({ filename: `${n}.pdf`, content: three }));
    expect(planAttachments(files, caps).map((p) => p.index)).toEqual([0, 1]); // 5 MB per email
    expect(planAttachments(files, { ...caps, budgetBytes: 3 * 1024 * 1024 }).map((p) => p.index)).toEqual([0]);
    expect(planAttachments(files, { ...caps, budgetBytes: 0 })).toEqual([]);
  });

  it('enforces the file count cap', () => {
    const files = Array.from({ length: 15 }, (_, n) => ({ filename: `${n}.pdf`, content: pdf() }));
    expect(planAttachments(files, caps)).toHaveLength(DEFAULT_CAPS.maxFiles);
  });
});

describe('filenames', () => {
  it('strips path separators and control characters', () => {
    expect(safeFilename('../../etc/passwd\n.pdf', 'pdf')).toBe('....etcpasswd.pdf');
    expect(safeFilename(null, 'pdf')).toBe('attachment.pdf');
  });

  it('always builds an attachment disposition with a UTF-8 name', () => {
    expect(contentDisposition('Bühne "x".pdf')).toBe(
      `attachment; filename="B_hne "x".pdf"; filename*=UTF-8''B%C3%BChne%20%22x%22.pdf`,
    );
  });
});

function fakeSb(over: Partial<Record<keyof SupabaseClient, unknown>> = {}) {
  return {
    attachmentBytes24h: vi.fn().mockResolvedValue(0),
    insertAttachment: vi.fn().mockResolvedValue('11111111-1111-1111-1111-111111111111'),
    deleteAttachment: vi.fn().mockResolvedValue(undefined),
    attachmentOrphans: vi.fn().mockResolvedValue([]),
    ...over,
  } as unknown as SupabaseClient & Record<string, ReturnType<typeof vi.fn>>;
}
const bucket = () => ({ put: vi.fn().mockResolvedValue({}), delete: vi.fn().mockResolvedValue(undefined) });

describe('storeAttachments', () => {
  it('registers and writes an allowed PDF under the owner/email path', async () => {
    const sb = fakeSb();
    const r2 = bucket();
    const paths = await storeAttachments(r2 as unknown as R2Bucket, sb, 'owner', 'email', [
      { filename: 'ticket.pdf', content: pdf() },
      { filename: 'x.html', content: enc('<html>') },
    ]);
    expect([...paths]).toEqual([[0, 'owner/email/0']]);
    expect(sb.insertAttachment).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'owner/email/0', content_type: 'application/pdf', size_bytes: 64 }),
    );
    expect(r2.put).toHaveBeenCalledWith(
      'mailbox-attachments/11111111-1111-1111-1111-111111111111',
      expect.any(Uint8Array),
      expect.objectContaining({
        httpMetadata: expect.objectContaining({ contentDisposition: expect.stringMatching(/^attachment;/) }),
      }),
    );
  });

  it('drops the registry row when the R2 write fails', async () => {
    const sb = fakeSb();
    const r2 = { put: vi.fn().mockRejectedValue(new Error('r2 down')) };
    const paths = await storeAttachments(r2 as unknown as R2Bucket, sb, 'o', 'e', [
      { filename: 'ticket.pdf', content: pdf() },
    ]);
    expect(paths.size).toBe(0);
    expect(sb.deleteAttachment).toHaveBeenCalledWith('11111111-1111-1111-1111-111111111111');
  });

  it('stores nothing when the budget cannot be read', async () => {
    const sb = fakeSb({ attachmentBytes24h: vi.fn().mockRejectedValue(new Error('rpc')) });
    const r2 = bucket();
    const paths = await storeAttachments(r2 as unknown as R2Bucket, sb, 'o', 'e', [
      { filename: 'ticket.pdf', content: pdf() },
    ]);
    expect(paths.size).toBe(0);
    expect(r2.put).not.toHaveBeenCalled();
  });
});

describe('sweepAttachments', () => {
  it('deletes the R2 object before its registry row', async () => {
    const order: string[] = [];
    const sb = fakeSb({
      attachmentOrphans: vi.fn().mockResolvedValue([{ id: 'abc', name: 'o/e/0' }]),
      deleteAttachment: vi.fn(async () => void order.push('row')),
    });
    const r2 = { delete: vi.fn(async () => void order.push('r2')) };
    expect(await sweepAttachments(r2 as unknown as R2Bucket, sb)).toBe(1);
    expect(r2.delete).toHaveBeenCalledWith('mailbox-attachments/abc');
    expect(order).toEqual(['r2', 'row']);
  });
});
