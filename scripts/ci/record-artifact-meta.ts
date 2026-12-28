import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256Hex } from '../lib/artifact-provenance.ts';
import { validateBuildInfo } from '../lib/build-info-types.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

function main(): void {
  const buildInfoPath = path.join(REPO_ROOT, 'dist-pages', 'build-info.json');
  const rawBuffer = readFileSync(buildInfoPath);
  const raw = rawBuffer.toString('utf8');
  const info = validateBuildInfo(JSON.parse(raw), 'dist-pages/build-info.json');

  const expectedSha = process.env.EXPECTED_COMMIT_SHA?.trim();
  if (expectedSha && info.commitSha !== expectedSha) {
    throw new Error(
      `[record-artifact-meta] dist-pages/build-info.json commitSha (${info.commitSha}) !== expected (${expectedSha}).`,
    );
  }

  const expectedPublishMode = process.env.EXPECTED_PUBLISH_MODE?.trim();
  if (expectedPublishMode && info.publishMode !== expectedPublishMode) {
    throw new Error(
      `[record-artifact-meta] dist-pages/build-info.json publishMode (${info.publishMode}) !== expected (${expectedPublishMode}).`,
    );
  }

  if (process.env.GRADATOR_REQUIRE_CLEAN_WORKTREE === '1' && info.dirty) {
    throw new Error(
      '[record-artifact-meta] Refusing to record dirty build artifact for publishing.',
    );
  }

  const digest = sha256Hex(rawBuffer);
  const lines = [
    `verified_sha=${info.commitSha}`,
    `verified_dirty=${String(info.dirty)}`,
    `verified_publish_mode=${info.publishMode}`,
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
