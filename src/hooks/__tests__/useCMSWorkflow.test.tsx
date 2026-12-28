import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const fixture = vi.hoisted(() => ({
  calls: [] as string[],
  rpc: vi.fn(),
  meta: vi.fn(),
  write: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u-1' } }) }));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: true, isModerator: true }),
}));
vi.mock('@/config/contentTypes', () => ({
  getContentType: () => ({
    lifecycle: { type: 'event', archive: { column: 'review_status', value: 'archived' } },
  }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: fixture.rpc }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      upsert: (...args: unknown[]) => {
        fixture.calls.push(table);
        return fixture.meta(...args);
      },
      insert: (...args: unknown[]) => {
        fixture.calls.push(table);
        return fixture.write(...args);
      },
    }),
  },
}));
import { useCMSWorkflow } from '../useCMSWorkflow';

beforeEach(() => {
  fixture.calls.length = 0;
  fixture.rpc.mockReset().mockImplementation((fn: string) => {
    fixture.calls.push(fn);
    return Promise.resolve({
      data: fn === 'archive_entity' ? { archived: true } : { restored: true },
      error: null,
    });
  });
  fixture.meta.mockReset().mockResolvedValue({ error: null });
  fixture.write.mockReset().mockResolvedValue({ error: null });
});

describe('useCMSWorkflow editorial event lifecycle', () => {
  it('exposes archive for a hidden but not archived event', () => {
    const { result } = renderHook(() => useCMSWorkflow('draft', 'events'));
    expect(typeof result.current.transition).toBe('function');
    expect(result.current.isTransitioning).toBe(false);
    expect(result.current.availableTransitions.some((t) => t.to === 'archived')).toBe(true);
  });

  it('uses native event archive before writing sidecar/comment/audit', async () => {
    const { result } = renderHook(() => useCMSWorkflow('published', 'events'));
    await act(async () => {
      expect(await result.current.transition('events', 'event-1', 'archived', 'Wrong import')).toBe(
        true,
      );
    });
    expect(fixture.rpc).toHaveBeenCalledWith('archive_entity', {
      p_type: 'event',
      p_id: 'event-1',
      p_reason: 'Wrong import',
    });
    expect(fixture.calls).toEqual([
      'archive_entity',
      'cms_content_metadata',
      'cms_review_comments',
      'cms_audit_log',
    ]);
  });

  it('refuses a failed native archive without false sidecar or comments', async () => {
    fixture.rpc.mockImplementationOnce(() => {
      fixture.calls.push('archive_entity');
      return Promise.resolve({ data: null, error: { message: 'Native refusal' } });
    });
    const { result } = renderHook(() => useCMSWorkflow('draft', 'events'));
    await act(async () => {
      expect(await result.current.transition('events', 'event-1', 'archived', 'Wrong import')).toBe(
        false,
      );
    });
    expect(fixture.calls).toEqual(['archive_entity']);
    expect(result.current.error).toContain('Native refusal');
  });

  it('does not report restored when native restore returns false', async () => {
    fixture.rpc.mockImplementationOnce(() => {
      fixture.calls.push('restore_entity');
      return Promise.resolve({ data: { restored: false }, error: null });
    });
    const { result } = renderHook(() => useCMSWorkflow('archived', 'events'));
    await act(async () => {
      expect(await result.current.transition('events', 'event-1', 'draft')).toBe(false);
    });
    expect(fixture.calls).toEqual(['restore_entity']);
    expect(result.current.error).toContain('not applied');
  });

  it('reloads authoritative archive state even if secondary metadata fails', async () => {
    fixture.meta.mockResolvedValueOnce({ error: { message: 'Metadata failed' } });
    const { result } = renderHook(() => useCMSWorkflow('published', 'events'));
    await act(async () => {
      expect(await result.current.transition('events', 'event-1', 'archived')).toBe(true);
    });
    expect(result.current.error).toContain('Event lifecycle changed');
    expect(fixture.calls).toEqual(['archive_entity', 'cms_content_metadata']);
  });
});
