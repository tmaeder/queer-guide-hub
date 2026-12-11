import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { extractLocalPart, publicAdminAddress, PUBLIC_ADMIN_LOCAL_PARTS, type Env } from '../src/index';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_input, init) =>
    init?.method === 'HEAD'
      ? new Response(null, { headers: { 'content-range': '*/0' } })
      : new Response(null, { status: 201 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const put = vi.fn().mockResolvedValue({});
  const env = {
    INBOX_DOMAIN: 'queer.guide', SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key', PRIVATE_IMAGES: { put },
    AI: { run: vi.fn() },
  } as unknown as Env;
  const deliver = (to: string, messageId = '<public-mail@example.com>') => worker.email({
    to, from: 'sender@example.com', raw: new Response([
      'From: Sender <sender@example.com>', 'To: unrelated-user@queer.guide',
      'Reply-To: Person <person@example.org>',
      'Subject: Public contact routing test', ...(messageId ? [`Message-ID: ${messageId}`] : []),
      'Content-Type: text/plain; charset=utf-8', '', 'Private message for admins.',
    ].join('\r\n')).body!,
  }, env, {} as ExecutionContext);
  return { fetchMock, put, env, deliver };
}

describe('published role mail', () => {
  it.each(PUBLIC_ADMIN_LOCAL_PARTS)('delivers %s to admin ingestions, bypassing username resolution and AI', async (local) => {
    const { fetchMock, put, env, deliver } = fixture();
    await deliver(`${local.toUpperCase()}+case@queer.guide`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('from_address=eq.sender%40example.com');
    expect(fetchMock.mock.calls[1]![0]).toBe('https://example.supabase.co/rest/v1/email_ingestions');
    const row = JSON.parse(String(fetchMock.mock.calls[1]![1]!.body));
    expect(row).toMatchObject({
      to_address: `${local}@queer.guide`, from_address: 'sender@example.com',
      subject: 'Public contact routing test', body_text: 'Private message for admins.',
      status: 'no_content', ai_extraction: { source: 'public_admin_email', reply_to: 'person@example.org', message_id: '<public-mail@example.com>' },
    });
    expect(put).toHaveBeenCalledWith(`admin-inbound-email/${row.id}.eml`, expect.any(Uint8Array), expect.any(Object));
    expect(env.AI.run).not.toHaveBeenCalled();
    expect(extractLocalPart(`${local}@queer.guide`, 'queer.guide')).toBeNull();
  });

  it('uses envelope recipient and keeps retry IDs stable while separating recipients without Message-ID', async () => {
    const { fetchMock, deliver } = fixture();
    await deliver('dmca@queer.guide');
    await deliver('dmca@queer.guide');
    await deliver('dmca@queer.guide', '');
    await deliver('safety@queer.guide', '');
    const ids = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
      .map(([, init]) => JSON.parse(String(init?.body)).id);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[3]);
  });

  it('propagates storage and database failures so Cloudflare retries', async () => {
    const { fetchMock, put, deliver } = fixture();
    put.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(deliver('dmca@queer.guide')).rejects.toThrow('storage unavailable');
    fetchMock.mockImplementation(async (_input, init) => init?.method === 'HEAD'
      ? new Response(null, { headers: { 'content-range': '*/0' } })
      : new Response(null, { status: 503 }));
    await expect(deliver('dmca@queer.guide')).rejects.toThrow('delivery failed');
  });

  it.each(['dmca@evil.example', 'person@queer.guide', 'dmca@@queer.guide', 'legal@sub.queer.guide'])('does not classify %s as admin mail', (address) => {
    expect(publicAdminAddress(address, 'queer.guide')).toBeNull();
  });
});
