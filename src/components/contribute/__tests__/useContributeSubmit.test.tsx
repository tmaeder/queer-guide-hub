/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const insertRow = vi.fn();
const toast = vi.fn();
const uploadImageToR2 = vi.fn();
let currentUser: { id: string } | null = null;

vi.mock('@/hooks/usePageFetchers', () => ({
  insertRow: (...args: unknown[]) => insertRow(...args),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: currentUser }) }));
vi.mock('@/lib/uploadImageToR2', () => ({
  uploadImageToR2: (...args: unknown[]) => uploadImageToR2(...args),
}));
vi.mock('@/utils/feedbackContext', () => ({
  captureContext: () => ({ url: 'https://queer.guide/venue/x', viewport: '390x844' }),
}));

import { useContributeSubmit } from '../useContributeSubmit';

type Inserted = {
  content_type: string;
  data: Record<string, unknown>;
  submitted_by: string | null;
};

const lastInsert = (): Inserted => insertRow.mock.calls.at(-1)?.[1] as Inserted;

beforeEach(() => {
  insertRow.mockReset().mockResolvedValue({ error: null });
  toast.mockReset();
  uploadImageToR2.mockReset().mockResolvedValue('https://img.queer.guide/shot.jpg');
  currentUser = null;
});

describe('useContributeSubmit', () => {
  it('writes a correction to community_submissions with the entity triple', async () => {
    const { result } = renderHook(() => useContributeSubmit());

    await act(async () => {
      await result.current.submit({
        contentType: 'correction',
        payload: {
          entity_type: 'venues',
          entity_id: 'venue-123',
          entity_name: 'Berghain',
          page_url: 'https://queer.guide/venue/berghain',
          problem: 'Closed permanently',
          correct_value: null,
          contact_email: null,
        },
        honeypot: '',
        successMessage: 'thanks',
      });
    });

    expect(insertRow).toHaveBeenCalledTimes(1);
    expect(insertRow.mock.calls[0]?.[0]).toBe('community_submissions');

    const row = lastInsert();
    expect(row.content_type).toBe('correction');
    expect(row.data.entity_type).toBe('venues');
    expect(row.data.entity_id).toBe('venue-123');
    expect(row.data.problem).toBe('Closed permanently');
    // The auto-captured context rides alongside the payload, not inside it.
    expect(row.data.context).toMatchObject({ url: expect.any(String) });
  });

  it('sends submitted_by null for an anonymous reader', async () => {
    // Anon RLS permits the insert; `submitted_by` must be null rather than
    // undefined or a placeholder, or the policy's own `= auth.uid()` sibling
    // would be the one evaluated.
    const { result } = renderHook(() => useContributeSubmit());
    await act(async () => {
      await result.current.submit({
        contentType: 'correction',
        payload: { problem: 'x' },
        honeypot: '',
        successMessage: 'thanks',
      });
    });
    expect(lastInsert().submitted_by).toBeNull();
    expect(result.current.isSignedIn).toBe(false);
  });

  it('attributes the row when signed in', async () => {
    currentUser = { id: 'user-9' };
    const { result } = renderHook(() => useContributeSubmit());
    await act(async () => {
      await result.current.submit({
        contentType: 'feedback',
        payload: { title: 't', description: 'd', category: 'bug' },
        honeypot: '',
        successMessage: 'thanks',
      });
    });
    expect(lastInsert().submitted_by).toBe('user-9');
    expect(result.current.isSignedIn).toBe(true);
  });

  it('drops a honeypot-filled submission SILENTLY', async () => {
    const { result } = renderHook(() => useContributeSubmit());
    let returned: boolean | undefined;
    await act(async () => {
      returned = await result.current.submit({
        contentType: 'feedback',
        payload: { title: 't', description: 'd', category: 'bug' },
        honeypot: 'http://spam.example',
        successMessage: 'thanks',
      });
    });

    expect(returned).toBe(false);
    expect(insertRow).not.toHaveBeenCalled();
    // Silence is the point: telling a bot which field betrayed it is how a
    // honeypot stops working. No toast, no error, no state change.
    expect(toast).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('still submits when the screenshot upload fails', async () => {
    currentUser = { id: 'user-9' };
    uploadImageToR2.mockRejectedValue(new Error('403'));
    const { result } = renderHook(() => useContributeSubmit());

    await act(async () => {
      await result.current.submit({
        contentType: 'feedback',
        payload: { title: 't', description: 'd', category: 'bug' },
        honeypot: '',
        screenshot: new Blob(['x']),
        successMessage: 'thanks',
      });
    });

    // The report is worth more than the attachment, so a failed upload
    // degrades to `screenshot_url: null` rather than losing the submission.
    expect(insertRow).toHaveBeenCalledTimes(1);
    expect(lastInsert().data.screenshot_url).toBeNull();
    expect(result.current.status).toBe('submitted');
  });

  it('never uploads when no screenshot was captured', async () => {
    const { result } = renderHook(() => useContributeSubmit());
    await act(async () => {
      await result.current.submit({
        contentType: 'correction',
        payload: { problem: 'x' },
        honeypot: '',
        screenshot: null,
        successMessage: 'thanks',
      });
    });
    expect(uploadImageToR2).not.toHaveBeenCalled();
    expect(lastInsert().data.screenshot_url).toBeNull();
  });

  it('reports a failed insert instead of claiming success', async () => {
    insertRow.mockResolvedValue({ error: new Error('rls denied') });
    const { result } = renderHook(() => useContributeSubmit());

    let returned: boolean | undefined;
    await act(async () => {
      returned = await result.current.submit({
        contentType: 'correction',
        payload: { problem: 'x' },
        honeypot: '',
        successMessage: 'thanks',
      });
    });

    // `insertRow` RESOLVES with an `{ error }` object rather than rejecting,
    // so a path that only try/catches would report success on a refused write.
    expect(returned).toBe(false);
    expect(result.current.status).toBe('idle');
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Submission failed', variant: 'destructive' }),
    );
  });
});
