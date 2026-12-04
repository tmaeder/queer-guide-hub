/**
 * @vitest-environment jsdom
 */
import type { UnifiedMediaItem } from '../types';
import { describe, it, expect } from 'vitest';
import {
  getFileType,
  formatFileSize,
  getFileIcon,
  getOptimizationStatusBadge,
  getOptimizationIcon,
  getImageUrl,
  getThumbnailUrl,
  entityTypeLabel,
  entityAdminPath,
} from '../utils';

describe('MediaLibrary/utils', () => {
  it('getFileType', () => {
    expect(getFileType('x.png')).toBeDefined();
  });
  it('formatFileSize', () => {
    expect(formatFileSize(0)).toBeDefined();
    expect(formatFileSize(1024)).toBeDefined();
    expect(formatFileSize(null)).toBeDefined();
  });
  it('getFileIcon returns a node', () => {
    expect(getFileIcon('image/png')).toBeDefined();
  });
  it('getOptimization helpers', () => {
    expect(getOptimizationStatusBadge('pending' as never)).toBeDefined();
    expect(getOptimizationIcon('pending' as never)).toBeDefined();
  });
  it('getImageUrl / getThumbnailUrl', () => {
    expect(typeof getImageUrl({ public_url: 'x' } as never)).toBe('string');
    expect(typeof getThumbnailUrl({ public_url: 'x' } as never)).toBe('string');
  });
  it('entityTypeLabel and entityAdminPath', () => {
    expect(typeof entityTypeLabel('venue')).toBe('string');
    expect(typeof entityAdminPath('venue', 'v1')).toBe('string');
  });
});

it('never constructs a public URL or thumbnail for private media', () => {
  const item = {
    source_type: 'cms_media',
    access_level: 'internal',
    storage_path: 'internal/photo.webp',
    bucket_name: 'dam-private',
    url: 'https://storage.invalid/private',
    thumbnail_url: 'https://storage.invalid/thumb',
  } as UnifiedMediaItem;
  expect(getImageUrl(item)).toBe('');
  expect(getThumbnailUrl(item)).toBe('');
});
