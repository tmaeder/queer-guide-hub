import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { HELD_KNOWLEDGE_COVERS } from '../../src/config/heldKnowledgeCovers';

export { HELD_KNOWLEDGE_COVERS };

function inside(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate);
  return (
    relative !== '' &&
    !path.isAbsolute(relative) &&
    relative !== '..' &&
    !relative.startsWith('..' + path.sep)
  );
}

export function excludeHeldKnowledgeCovers(root: string, publicDir: string, outDir: string): void {
  const rootReal = fs.realpathSync(root);
  const output = path.resolve(root, outDir);
  const outputReal = fs.realpathSync(output);
  const source = fs.realpathSync(publicDir);
  if (
    !inside(rootReal, outputReal) ||
    outputReal !== output ||
    outputReal === source ||
    inside(source, outputReal) ||
    inside(outputReal, source)
  ) {
    throw new Error('Knowledge cover hold refuses unsafe build output directory');
  }
  let parent = outputReal;
  for (const segment of ['images', 'knowledge', 'articles']) {
    parent = path.join(parent, segment);
    let entry: fs.Stats;
    try {
      entry = fs.lstatSync(parent);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      throw new Error('Knowledge cover hold refuses unexpected output directory');
    }
  }
  for (const slug of HELD_KNOWLEDGE_COVERS) {
    const file = path.join(parent, slug + '.webp');
    // lstat, not existsSync: a dangling symlink is also a malformed output.
    let entry: fs.Stats;
    try {
      entry = fs.lstatSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    if (!entry.isFile() || entry.isSymbolicLink()) {
      throw new Error('Knowledge cover hold refuses unexpected output file');
    }
    fs.unlinkSync(file);
  }
}

export function knowledgeCoverReleaseHold(): Plugin {
  let root: string;
  let publicDir: string;
  let outDir: string;
  return {
    name: 'knowledge-cover-release-hold',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      publicDir = config.publicDir;
      outDir = config.build.outDir;
    },
    writeBundle: {
      order: 'post',
      handler() {
        // Vite's publicDir has already been copied into the output at this point.
        // Fail closed rather than allowing an affected artifact to reach Pages.
        excludeHeldKnowledgeCovers(root, publicDir, outDir);
      },
    },
  };
}
