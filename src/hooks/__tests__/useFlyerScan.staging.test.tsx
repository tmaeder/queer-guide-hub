/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const extractSpy = vi.fn();
const uploadSpy = vi.fn();
const invokeSpy = vi.fn();
const deleteSpy = vi.fn();

vi.mock('@/lib/extractFileContent', () => ({
  extractFileContent: (file: File) => extractSpy(file),
}));
vi.mock('@/lib/uploadImageToR2', () => ({
  uploadImageToR2: (...args: unknown[]) => uploadSpy(...args),
  deletePublicImage: (...args: unknown[]) => deleteSpy(...args),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'test-user' } }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invokeSpy(...args) } },
}));

import { useFlyerScan } from '../useFlyerScan';

const image = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

const ITEM = {
  detected_type: 'event',
  fields: { title: { value: 'Pride Night', confidence: 0.9, source: 'vision' } },
  matches: {
    venue_candidates: [],
    city: null,
    country: null,
    duplicate_events: [],
    duplicate_venues: [],
  },
};

function analyzeOk() {
  return { data: { scan_id: 's1', items: [ITEM], raw_text: '', language: 'en' }, error: null };
}

describe('useFlyerScan — staging pages into flyers', () => {
  beforeEach(() => {
    extractSpy.mockReset();
    uploadSpy.mockReset();
    invokeSpy.mockReset();
    deleteSpy.mockReset().mockResolvedValue(undefined);
    extractSpy.mockImplementation(async (f: File) => ({
      mode: 'image',
      imageBlob: new Blob(['jpeg'], { type: 'image/jpeg' }),
      fileName: f.name,
    }));
    let n = 0;
    uploadSpy.mockImplementation(async () => `https://img.queer.guide/flyer-scans/${++n}.jpg`);
  });

  it('uploads a page as soon as it is added, before Scan is pressed', async () => {
    const { result } = renderHook(() => useFlyerScan());
    act(() => {
      result.current.addFiles([image('front.jpg')]);
    });
    expect(result.current.scanState).toBe('staging');
    await waitFor(() => expect(result.current.groups[0].pages[0].status).toBe('ready'));
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(invokeSpy).not.toHaveBeenCalled();
  });

  it('reads front and back in ONE analyze call, marked as one flyer', async () => {
    invokeSpy.mockResolvedValue(analyzeOk());
    const { result } = renderHook(() => useFlyerScan());
    act(() => {
      result.current.addFiles([image('front.jpg')]);
    });
    const groupId = result.current.groups[0].id;
    act(() => {
      result.current.addFiles([image('back.jpg')], { groupId });
    });
    expect(result.current.groups).toHaveLength(1);
    expect(result.current.groups[0].pages).toHaveLength(2);

    await act(async () => {
      await result.current.scanStaged();
    });

    expect(invokeSpy).toHaveBeenCalledTimes(1);
    const [fn, opts] = invokeSpy.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(fn).toBe('analyze-flyer');
    expect(opts.body.image_urls).toHaveLength(2);
    expect(opts.body.pages_belong_together).toBe(true);
    expect(typeof opts.body.client_scan_id).toBe('string');
    expect(result.current.scanState).toBe('results');
    expect(result.current.results[0].page_count).toBe(2);
  });

  it('scans separately picked files as separate flyers, and can combine them', async () => {
    invokeSpy.mockResolvedValue(analyzeOk());
    const { result } = renderHook(() => useFlyerScan());
    act(() => {
      result.current.addFiles([image('a.jpg'), image('b.jpg')]);
    });
    expect(result.current.groups).toHaveLength(2);
    act(() => result.current.mergeGroups());
    expect(result.current.groups).toHaveLength(1);
    expect(result.current.groups[0].pages.map((p) => p.fileName)).toEqual(['a.jpg', 'b.jpg']);
    act(() => result.current.splitGroup(result.current.groups[0].id));
    expect(result.current.groups).toHaveLength(2);
  });

  it('caps a flyer at 5 pages and reports the overflow', () => {
    const { result } = renderHook(() => useFlyerScan());
    act(() => {
      result.current.addFiles([image('1.jpg')]);
    });
    const groupId = result.current.groups[0].id;
    let overflow = 0;
    act(() => {
      overflow = result.current.addFiles(
        ['2', '3', '4', '5', '6', '7'].map((n) => image(`${n}.jpg`)),
        { groupId },
      ).overflow;
    });
    expect(result.current.groups[0].pages).toHaveLength(5);
    expect(overflow).toBe(2);
  });

  it('retries a dropped analyze call with the SAME idempotency key', async () => {
    invokeSpy
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(analyzeOk());
    const { result } = renderHook(() => useFlyerScan());
    act(() => {
      result.current.addFiles([image('front.jpg')]);
    });
    await act(async () => {
      await result.current.scanStaged();
    });
    expect(invokeSpy).toHaveBeenCalledTimes(2);
    const ids = invokeSpy.mock.calls.map(
      (c) => (c[1] as { body: { client_scan_id: string } }).body.client_scan_id,
    );
    expect(ids[0]).toBe(ids[1]);
    expect(result.current.scanState).toBe('results');
  });

  it('retries a failed page upload instead of failing the scan', async () => {
    uploadSpy
      .mockRejectedValueOnce(new TypeError('Load failed'))
      .mockResolvedValueOnce('https://img.queer.guide/flyer-scans/x.jpg');
    const { result } = renderHook(() => useFlyerScan());
    act(() => {
      result.current.addFiles([image('front.jpg')]);
    });
    await waitFor(() => expect(result.current.groups[0].pages[0].status).toBe('ready'), {
      timeout: 4000,
    });
    expect(uploadSpy).toHaveBeenCalledTimes(2);
  });

  it('removing a page deletes its uploaded image and empties back to idle', async () => {
    const { result } = renderHook(() => useFlyerScan());
    act(() => {
      result.current.addFiles([image('front.jpg')]);
    });
    await waitFor(() => expect(result.current.groups[0].pages[0].status).toBe('ready'));
    const page = result.current.groups[0].pages[0];
    act(() => result.current.removePage(page.id));
    expect(deleteSpy).toHaveBeenCalledWith(page.imageUrl);
    expect(result.current.groups).toHaveLength(0);
    expect(result.current.scanState).toBe('idle');
  });

  it('turns a scanned multi-page PDF into pages of one flyer', async () => {
    extractSpy.mockResolvedValueOnce({
      mode: 'image',
      imageBlob: new Blob(['p1']),
      imageBlobs: [new Blob(['p1']), new Blob(['p2'])],
      fileName: 'flyer.pdf',
    });
    const { result } = renderHook(() => useFlyerScan());
    act(() => {
      result.current.addFiles([new File(['%PDF'], 'flyer.pdf', { type: 'application/pdf' })]);
    });
    await waitFor(() => expect(result.current.groups[0].pages).toHaveLength(2));
    await waitFor(() =>
      expect(result.current.groups[0].pages.every((p) => p.status === 'ready')).toBe(true),
    );
  });
});
