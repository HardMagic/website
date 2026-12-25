import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Repo weight gate (HardMagic/website#2). A depth-1 CI clone transfers the tip's
// objects, so the tracked tree is what every job pays for. These checks keep the
// tree from growing back past the ceilings below.

const repositoryRoot = resolve(import.meta.dirname, '../..');

// Build and tooling output, never tracked. Mirrors .gitignore.
const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules', '.npm', '.astro', 'dist', 'test-results', '.pages', '.source-public']);

// Largest single tracked file, in bytes.
const MAX_FILE_BYTES = 5_500_000;

// Total size of the tracked tree, in bytes: a ratchet just above the measured
// tree after the screenshots were removed and the editorial PNG sources were
// re-encoded as WebP. A depth-1 pack of that tree stays under the 20 MB clone
// target. Raise it only with a written reason on the MR.
const TRACKED_TREE_BUDGET_BYTES = 25_000_000;

const walk = (directory: string, files: Array<{ path: string; bytes: number }> = []) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
    const full = join(directory, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.isFile()) files.push({ path: full.slice(repositoryRoot.length + 1), bytes: statSync(full).size });
  }
  return files;
};

describe('repository weight', () => {
  const files = walk(repositoryRoot);
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);

  it('does not carry the screenshots directory in the tree', () => {
    expect(existsSync(join(repositoryRoot, 'screenshots'))).toBe(false);
  });

  it('keeps every file under the per-file cap', () => {
    const oversized = files.filter((file) => file.bytes > MAX_FILE_BYTES).map((file) => `${file.path} (${file.bytes} bytes)`);
    expect(oversized).toEqual([]);
  });

  it('keeps the tracked tree within the ratchet budget', () => {
    expect(totalBytes).toBeLessThanOrEqual(TRACKED_TREE_BUDGET_BYTES);
  });
});
