// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  excludeHeldKnowledgeCovers,
  HELD_KNOWLEDGE_COVERS,
  knowledgeCoverReleaseHold,
} from '../../../scripts/vite/knowledge-cover-release-hold';

function fixture(
  run: (
    root: string,
    source: string,
    out: string,
    sourceArticles: string,
    outArticles: string,
  ) => void,
): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qg-knowledge-cover-test-'));
  try {
    const source = path.join(root, 'public');
    const out = path.join(root, 'dist');
    const content = 'images/knowledge/articles';
    const sourceArticles = path.join(source, content);
    const outArticles = path.join(out, content);
    fs.mkdirSync(sourceArticles, { recursive: true });
    fs.mkdirSync(outArticles, { recursive: true });
    run(root, source, out, sourceArticles, outArticles);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
}

describe('Knowledge cover release packaging', () => {
  it('excludes only exact held generated copies, preserves source and unrelated output, and is idempotent', () => {
    fixture((root, source, out, sourceArticles, outArticles) => {
      expect(new Set(HELD_KNOWLEDGE_COVERS).size).toBe(72);
      for (const slug of HELD_KNOWLEDGE_COVERS) {
        fs.writeFileSync(path.join(sourceArticles, slug + '.webp'), 'synthetic source');
        fs.writeFileSync(path.join(outArticles, slug + '.webp'), 'synthetic output');
      }
      for (const name of ['approved.webp', 'flirt-other.webp']) {
        fs.writeFileSync(path.join(outArticles, name), 'synthetic output');
      }
      excludeHeldKnowledgeCovers(root, source, out);
      excludeHeldKnowledgeCovers(root, source, out);
      expect(fs.readdirSync(sourceArticles)).toHaveLength(72);
      expect(fs.readdirSync(outArticles).sort()).toEqual(['approved.webp', 'flirt-other.webp']);
    });
  });

  it('fails closed for source, root and aliased output locations', () => {
    fixture((root, source) => {
      expect(() => excludeHeldKnowledgeCovers(root, source, source)).toThrow(/unsafe/);
      expect(() => excludeHeldKnowledgeCovers(root, source, root)).toThrow(/unsafe/);
      const alias = path.join(root, 'alias');
      fs.symlinkSync(source, alias, 'dir');
      expect(() => excludeHeldKnowledgeCovers(root, source, alias)).toThrow(/unsafe/);
    });
  });

  it('refuses malformed held files, including dangling links and directories', () => {
    fixture((root, source, out, _sourceArticles, outArticles) => {
      const affected = path.join(outArticles, 'flirt.webp');
      fs.symlinkSync(path.join(root, 'missing'), affected);
      expect(() => excludeHeldKnowledgeCovers(root, source, out)).toThrow(/unexpected output file/);
      fs.unlinkSync(affected);
      fs.mkdirSync(affected);
      expect(() => excludeHeldKnowledgeCovers(root, source, out)).toThrow(/unexpected output file/);
    });
  });

  it('refuses symlinked output subdirectories and accepts an absent output subtree', () => {
    fixture((root, source, out, _sourceArticles, outArticles) => {
      fs.rmdirSync(outArticles);
      excludeHeldKnowledgeCovers(root, source, out);
      fs.symlinkSync(source, outArticles, 'dir');
      expect(() => excludeHeldKnowledgeCovers(root, source, out)).toThrow(
        /unexpected output directory/,
      );
    });
  });

  it('runs as a failure-propagating build-only post-write hook', () => {
    const plugin = knowledgeCoverReleaseHold();
    expect(plugin.apply).toBe('build');
    expect(plugin.writeBundle).toMatchObject({ order: 'post' });
  });
});
