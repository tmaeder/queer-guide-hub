/** @vitest-environment jsdom */
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const scan = vi.hoisted(() => ({
  addFiles: vi.fn(),
  startUrlScan: vi.fn(),
  navigate: vi.fn(),
  files: [] as File[],
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => scan.navigate }));
vi.mock('@/hooks/useFlyerScan', () => ({
  useFlyerScan: () => ({
    scanState: 'idle',
    error: null,
    currentFileIndex: 0,
    totalFiles: 0,
    results: [],
    addFiles: scan.addFiles,
    startUrlScan: scan.startUrlScan,
    reset: vi.fn(),
    submitBatch: vi.fn(),
  }),
}));
vi.mock('@/lib/sharedFiles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/sharedFiles')>()),
  takeSharedFiles: async () => scan.files,
}));
vi.mock('@/components/submission/FlyerScanUpload', () => ({ FlyerScanUpload: () => null }));
vi.mock('@/components/submission/FlyerScanResults', () => ({ FlyerScanResults: () => null }));

import FlyerScanBranch from '../FlyerScanBranch';

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<FlyerScanBranch onBack={vi.fn()} />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('FlyerScanBranch share hand-off', () => {
  beforeEach(() => {
    scan.addFiles.mockReset();
    scan.startUrlScan.mockReset();
    scan.navigate.mockReset();
    scan.files = [];
  });

  it('scans a shared link once and clears the params', () => {
    renderAt('/submit/scan?url=https%3A%2F%2Fx.com%2Fe');
    expect(scan.startUrlScan).toHaveBeenCalledTimes(1);
    expect(scan.startUrlScan).toHaveBeenCalledWith('https://x.com/e');
    expect(scan.navigate).toHaveBeenCalledWith('/submit/scan', { replace: true });
  });

  it('stages files the service worker parked, so front and back can be combined', async () => {
    scan.files = [new File(['x'], 'flyer.jpg', { type: 'image/jpeg' })];
    renderAt('/submit/scan?shared=files');
    await waitFor(() => expect(scan.addFiles).toHaveBeenCalledWith(scan.files));
  });

  it('ignores share params on other pages', () => {
    renderAt('/events?url=https%3A%2F%2Fx.com');
    expect(scan.startUrlScan).not.toHaveBeenCalled();
  });
});
