import { createContext, type ReactNode } from 'react';
import type { ContentTypeConfig } from '@/types/cms';
export interface WorkspaceAction {
  label: string;
  run: () => void | Promise<void>;
  destructive?: boolean;
  disabled?: boolean;
}
export interface ListSource {
  rows: Record<string, unknown>[];
  loading: boolean;
  error?: string | null;
  refresh: () => void;
}
export interface WorkspaceListOptions {
  configOverride?: ContentTypeConfig;
  source?: ListSource;
  workspace?: boolean;
  operational?: boolean;
  onEditRow?: (row: Record<string, unknown>) => void;
  rowActions?: (row: Record<string, unknown>, refresh: () => void) => WorkspaceAction[];
  tools?: ReactNode;
  refreshKey?: number;
  selectionTools?: (rows: Record<string, unknown>[], refresh: () => void) => ReactNode;
}

// Only the visible list contributes to the workspace header. The directory
// stays mounted in the background to preserve its filters and selection.
export const WorkspaceHeaderContext = createContext<{
  activeId: string;
  count: HTMLSpanElement | null;
  actions: HTMLDivElement | null;
} | null>(null);
