import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBuildInfo } from '../lib/build-info-types.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

function main(): void {
  const buildInfoPath = path.join(REPO_ROOT, 'dist-pages', 'build-info.json');
  const raw = readFileSync(buildInfoPath, 'utf8');
  const info = validateBuildInfo(JSON.parse(raw), 'dist-pages/build-info.json');

  const expectedSha = process.env.EXPECTED_COMMIT_SHA?.trim();
  if (expectedSha && info.commitSha !== expectedSha) {
    throw new Error(
      `[record-artifact-meta] dist-pages/build-info.json commitSha (${info.commitSha}) !== expected (${expectedSha}).`,
    );
  }

  if (process.env.GRADATOR_REQUIRE_CLEAN_WORKTREE === '1' && info.dirty) {
    throw new Error(
      '[record-artifact-meta] Refusing to record dirty build artifact for publishing.',
    );
  }

  const digest = createHash('sha256').update(raw, 'utf8').digest('hex');
  const lines = [
    `verified_sha=${info.commitSha}`,
    `verified_dirty=${String(info.dirty)}`,
    `build_info_sha256=${digest}`,
  ];

  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    appendFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');
  } else {
    console.log(lines.join('\n'));
  }
}

main();
