/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { useToastMock, useUploadMock, uploadMutateAsync } = vi.hoisted(() => ({
  useToastMock: vi.fn(),
  useUploadMock: vi.fn(),
  uploadMutateAsync: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_k: string, d?: string) => d ?? _k }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: useToastMock }));
vi.mock('@/hooks/useTripDocuments', () => ({
  useUploadDocument: useUploadMock,
}));
const backupState = vi.hoisted(() => ({ state: 'none' as 'none' | 'locked' | 'unlocked' }));
vi.mock('@/hooks/useBackupKey', () => ({
  useBackupKey: () => ({
    status: { data: { state: backupState.state, key: null, passkeyWraps: [] } },
  }),
}));
vi.mock('@/components/security/BackupKeyUnlock', () => ({
  BackupKeyUnlock: () => <div data-testid="unlock" />,
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: vi.fn().mockResolvedValue({ data: null, error: null }) } },
}));

import { AddDocumentDialog } from '../AddDocumentDialog';

beforeEach(() => {
  useToastMock.mockReset();
  useUploadMock.mockReset();
  uploadMutateAsync.mockReset();
  useToastMock.mockReturnValue({ toast: vi.fn() });
  useUploadMock.mockReturnValue({ mutateAsync: uploadMutateAsync, isPending: false });
});

describe('AddDocumentDialog', () => {
  it('renders nothing when closed', () => {
    render(<AddDocumentDialog open={false} onClose={vi.fn()} tripId="t1" />);
    expect(screen.queryByText(/passport/i)).toBeNull();
  });

  it('renders form when open', () => {
    render(<AddDocumentDialog open onClose={vi.fn()} tripId="t1" />);
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
  });

  describe('says what is and is not end-to-end encrypted', () => {
    it('trip documents are shared and not encrypted, whatever the key state', () => {
      backupState.state = 'unlocked';
      render(<AddDocumentDialog open onClose={vi.fn()} tripId="t1" />);
      expect(
        screen.getByText(/shared with this trip’s members\. Not end-to-end/),
      ).toBeInTheDocument();
    });

    it('personal documents are encrypted when the key is unlocked here', () => {
      backupState.state = 'unlocked';
      render(<AddDocumentDialog open onClose={vi.fn()} tripId={null} />);
      expect(
        screen.getByText(/End-to-end encrypted: the file is encrypted in your browser/),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/title, type, expiry date and notes are not encrypted/),
      ).toBeInTheDocument();
    });

    it('asks to unlock when the key exists but is locked on this device', () => {
      backupState.state = 'locked';
      render(<AddDocumentDialog open onClose={vi.fn()} tripId={null} />);
      expect(screen.getByTestId('unlock')).toBeInTheDocument();
    });

    it('points to setup and does not claim encryption when there is no key', () => {
      backupState.state = 'none';
      render(<AddDocumentDialog open onClose={vi.fn()} tripId={null} />);
      expect(screen.getByText(/not end-to-end encrypted/)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /set up a backup key/i })).toHaveAttribute(
        'href',
        '/settings/security',
      );
    });
  });
});
