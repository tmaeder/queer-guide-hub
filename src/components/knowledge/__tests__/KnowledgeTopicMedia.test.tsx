import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const motionPreference = vi.hoisted(() => ({ reduced: false }));
vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => motionPreference.reduced }));
import { KnowledgeTopicMedia } from '../KnowledgeTopicMedia';
import { KNOWLEDGE_TOPIC_MEDIA, knowledgeTopicMediaForSlug } from '@/config/knowledgeTopicMedia';
import { PUBLIC_PHOTOS } from '@/lib/publicPagePhotos';

describe('Curated topic media', () => {
  beforeEach(() => {
    motionPreference.reduced = false;
  });
  it('ships distinct, credited library derivatives without orphaned files', () => {
    const directory = resolve('public/images/knowledge/topics');
    const credits = JSON.parse(readFileSync(resolve(directory, 'credits.json'), 'utf8'));
    const assets = Object.values(KNOWLEDGE_TOPIC_MEDIA);
    expect(new Set(assets.map((asset) => asset.source)).size).toBe(assets.length);
    expect(
      new Set(credits.map((credit: { originalSha256: string }) => credit.originalSha256)).size,
    ).toBe(assets.length);
    const files = assets.flatMap((asset) => [asset.file, ...(asset.poster ? [asset.poster] : [])]);
    const previousFiles = credits.flatMap(
      (credit: { previousFiles?: string[] }) => credit.previousFiles ?? [],
    );
    expect(readdirSync(directory).sort()).toEqual(
      [...files, ...previousFiles, 'credits.json'].sort(),
    );
    for (const [slug, asset] of Object.entries(KNOWLEDGE_TOPIC_MEDIA)) {
      expect(asset.width).toBeGreaterThan(0);
      expect(asset.height).toBeGreaterThan(0);
      expect(asset.alt.length).toBeGreaterThan(15);
      expect(asset.source).toMatch(/^https:\/\/(www\.pexels\.com|unsplash\.com)\//);
      const provenance = credits.find((credit: { slug: string }) => credit.slug === slug);
      expect(provenance.source).toBe(asset.source);
      expect(provenance.originalSha256).toMatch(/^[a-f0-9]{64}$/);
      const bytes = readFileSync(resolve(directory, asset.file));
      expect(bytes.length).toBeGreaterThan(1000);
      expect(bytes.length).toBeLessThan(asset.kind === 'video' ? 8_000_000 : 300_000);
      if (asset.kind === 'video') {
        expect(provenance.audio).toBe(false);
        expect(provenance.encoding.crf).toBeLessThanOrEqual(20);
        expect(Math.max(asset.width, asset.height)).toBeGreaterThanOrEqual(1080);
        expect(provenance.duration).toBeLessThanOrEqual(10);
        expect(asset.poster).toBeTruthy();
      }
    }
    for (const slug of ['constructor', 'toString', 'unmapped-topic']) {
      expect(knowledgeTopicMediaForSlug(slug)).toBeUndefined();
    }
  });

  it('keeps topic originals distinct from general-page photographs', () => {
    const sourceKey = (source: string) => {
      const url = new URL(source);
      const leaf = url.pathname.split('/').filter(Boolean).at(-1)!;
      return url.hostname.includes('pexels')
        ? `pexels:${url.pathname.includes('/video/') ? 'video' : 'photo'}:${leaf.match(/\d+$/)?.[0]}`
        : `unsplash:${leaf.slice(-11)}`;
    };
    const generalSources = new Set(
      Object.values(PUBLIC_PHOTOS).map((photo) => sourceKey(photo.source)),
    );
    for (const [slug, media] of Object.entries(KNOWLEDGE_TOPIC_MEDIA)) {
      expect(generalSources.has(sourceKey(media.source)), slug).toBe(false);
    }
  });

  it('reserves photo dimensions and exposes its source credit', () => {
    const media = KNOWLEDGE_TOPIC_MEDIA.communication;
    render(<KnowledgeTopicMedia media={media} priority />);
    const image = screen.getByRole('img', { name: media.alt });
    expect(image).toHaveAttribute('width', String(media.width));
    expect(image).toHaveAttribute('height', String(media.height));
    expect(image).toHaveAttribute('loading', 'eager');
    expect(screen.getByRole('link', { name: media.credit })).toHaveAttribute('href', media.source);
  });

  it('autoplays silent illustrative clips without player UI', () => {
    const media = KNOWLEDGE_TOPIC_MEDIA['massage-oil'];
    const { container } = render(<KnowledgeTopicMedia media={media} />);
    const video = container.querySelector('video')!;
    expect(video).toHaveAttribute('aria-label', media.alt);
    expect(video).toHaveAttribute('poster', `/images/knowledge/topics/${media.poster}`);
    expect(video).not.toHaveAttribute('controls');
    expect(video).toHaveAttribute('playsinline');
    expect(video).toHaveAttribute('preload', 'metadata');
    expect(video).toHaveAttribute('autoplay');
    expect(video).toHaveAttribute('loop');
    expect(video.muted).toBe(true);
  });

  it('uses a still poster without mounting video when reduced motion is requested', () => {
    motionPreference.reduced = true;
    const media = KNOWLEDGE_TOPIC_MEDIA.drag;
    const { container } = render(<KnowledgeTopicMedia media={media} />);
    expect(container.querySelector('video')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: media.alt })).toHaveAttribute(
      'src',
      `/images/knowledge/topics/${media.poster}`,
    );
  });
});
