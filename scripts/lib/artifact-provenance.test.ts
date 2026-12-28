import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  inspectPagesArtifactTar,
  parseStrictVerifiedDirty,
  resolveDeployedRunArtifact,
  sha256Hex,
} from './artifact-provenance.ts';
import type { GradatorBuildInfo } from './build-info-types.ts';

const VALID_SHA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function makeBuildInfo(overrides: Partial<GradatorBuildInfo> = {}): GradatorBuildInfo {
  return {
    schemaVersion: 1,
    commitSha: VALID_SHA,
    shortSha: VALID_SHA.slice(0, 7),
    commitUrl: `https://github.com/mtsgi/gradator2/commit/${VALID_SHA}`,
    dirty: false,
    builtAt: '2026-12-27T00:00:00.000Z',
    releaseStatus: 'development',
    npmPublished: false,
    publishMode: 'auto',
    targetRef: 'master',
    packages: { core: '0.1.0', css: '0.1.0', web: '0.1.0', docs: '0.1.0' },
    site: {
      origin: 'https://mtsgi.github.io',
      basePath: '/gradator2/',
      editorUrl: 'https://mtsgi.github.io/gradator2/',
      docsUrl: 'https://mtsgi.github.io/gradator2/docs/',
    },
    ...overrides,
  };
}

function createPagesArtifactTar(files: Readonly<Record<string, string>>): {
  readonly tmpDir: string;
  readonly tarPath: string;
} {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'gradator-provenance-'));
  const siteDir = path.join(tmpDir, 'site');
  mkdirSync(siteDir, { recursive: true });

  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(siteDir, relPath);
    mkdirSync(path.dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content, 'utf8');
  }

  const tarPath = path.join(tmpDir, 'artifact.tar');
  execFileSync('tar', ['--directory', siteDir, '-cf', tarPath, '.'], { stdio: 'ignore' });
  return { tmpDir, tarPath };
}

describe('parseStrictVerifiedDirty', () => {
  it('accepts strictly "false" only', () => {
    expect(parseStrictVerifiedDirty('false')).toEqual({ ok: true, dirty: false });
  });

  it('rejects missing, empty, true, uppercase, whitespace, and arbitrary invalid values', () => {
    for (const invalid of [undefined, '', 'true', 'FALSE', 'False', ' false ', '0', 'no', 'null']) {
      const res = parseStrictVerifiedDirty(invalid);
      expect(res.ok, `Expected rejection for ${JSON.stringify(invalid)}`).toBe(false);
    }
  });
});

describe('inspectPagesArtifactTar', () => {
  it('extracts build-info.json, computes exact SHA-256, and verifies required files including hidden .well-known', () => {
    const buildInfoRaw = `${JSON.stringify(makeBuildInfo(), null, 2)}\n`;
    const { tmpDir, tarPath } = createPagesArtifactTar({
      'index.html': '<!doctype html><html></html>',
      '404.html': '<!doctype html><html>404</html>',
      'llms.txt': '# Gradator 2\n',
      'build-info.json': buildInfoRaw,
      'docs/index.html': '<!doctype html><html>docs</html>',
      'docs/.well-known/agent-skills/index.json': '{"skills":[]}',
    });

    try {
      const inspected = inspectPagesArtifactTar(tarPath);
      expect(inspected.buildInfoSha256).toBe(sha256Hex(buildInfoRaw));
      expect(inspected.buildInfo.commitSha).toBe(VALID_SHA);
      expect(inspected.buildInfo.dirty).toBe(false);
      expect(inspected.buildInfo.publishMode).toBe('auto');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects archives missing required files (e.g. hidden .well-known) or containing invalid build-info.json', () => {
    const buildInfoRaw = `${JSON.stringify(makeBuildInfo(), null, 2)}\n`;
    const missingHidden = createPagesArtifactTar({
      'index.html': '<html></html>',
      '404.html': '<html></html>',
      'llms.txt': '# guide',
      'build-info.json': buildInfoRaw,
      'docs/index.html': '<html></html>',
    });

    try {
      expect(() => inspectPagesArtifactTar(missingHidden.tarPath)).toThrow(
        /\.well-known\/agent-skills\/index\.json/,
      );
    } finally {
      rmSync(missingHidden.tmpDir, { recursive: true, force: true });
    }

    const badJson = createPagesArtifactTar({
      'index.html': '<html></html>',
      '404.html': '<html></html>',
      'llms.txt': '# guide',
      'build-info.json': '{ broken json',
      'docs/index.html': '<html></html>',
      'docs/.well-known/agent-skills/index.json': '{}',
    });

    try {
      expect(() => inspectPagesArtifactTar(badJson.tarPath)).toThrow(/Failed to parse/);
    } finally {
      rmSync(badJson.tmpDir, { recursive: true, force: true });
    }
  });
});

describe('resolveDeployedRunArtifact', () => {
  it('returns the single active matching github-pages artifact ID', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          artifacts: [
            { id: 987654321, name: 'github-pages', expired: false, digest: 'sha256:abc' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const artifact = await resolveDeployedRunArtifact({
      repository: 'mtsgi/gradator2',
      runId: '123456',
      artifactName: 'github-pages',
      token: 'test-token',
      fetchImpl: mockFetch,
    });
    expect(artifact).toEqual({ id: '987654321', name: 'github-pages', digest: 'sha256:abc' });
  });

  it('rejects missing, expired, duplicate-name, or HTTP-failed artifact API responses', async () => {
    const emptyFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ artifacts: [] }), { status: 200 });
    await expect(
      resolveDeployedRunArtifact({
        repository: 'mtsgi/gradator2',
        runId: '123456',
        artifactName: 'github-pages',
        token: 'test-token',
        fetchImpl: emptyFetch,
      }),
    ).rejects.toThrow(/Expected exactly 1 active/);

    const duplicateFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          artifacts: [
            { id: 101, name: 'github-pages', expired: false },
            { id: 102, name: 'github-pages', expired: false },
          ],
        }),
        { status: 200 },
      );
    await expect(
      resolveDeployedRunArtifact({
        repository: 'mtsgi/gradator2',
        runId: '123456',
        artifactName: 'github-pages',
        token: 'test-token',
        fetchImpl: duplicateFetch,
      }),
    ).rejects.toThrow(/found 2/);

    const forbiddenFetch: typeof fetch = async () => new Response('Forbidden', { status: 403 });
    await expect(
      resolveDeployedRunArtifact({
        repository: 'mtsgi/gradator2',
        runId: '123456',
        artifactName: 'github-pages',
        token: 'test-token',
        fetchImpl: forbiddenFetch,
      }),
    ).rejects.toThrow(/HTTP 403/);
  });
});

describe('ci.yml deploy-pages invariants', () => {
  it('preserves legacy concurrency group "pages", verifies actual uploaded artifact without rebuilding, and wires smoke-test digest & mode checks', () => {
    const workflowPath = path.resolve(import.meta.dirname, '../../.github/workflows/ci.yml');
    const yaml = readFileSync(workflowPath, 'utf8');
    const deployJobStart = yaml.indexOf('\n  deploy-pages:');
    expect(deployJobStart).toBeGreaterThan(0);
    const deployJobSection = yaml.slice(deployJobStart);

    // Concurrency group matches legacy pre-#20 workflow ("pages") with queue: max & cancel-in-progress: false
    expect(deployJobSection).toMatch(/concurrency:\s*\n(?:\s+#.*\n)*\s+group:\s+pages\s*\n/);
    expect(deployJobSection).toMatch(/cancel-in-progress:\s+false/);
    expect(deployJobSection).toMatch(/queue:\s+max/);

    // Minimal permissions include actions: read for run artifact ID verification
    expect(deployJobSection).toMatch(/actions:\s+read/);

    // Downloads uploaded github-pages artifact with digest verification and never rebuilds in deploy-pages
    expect(deployJobSection).toMatch(/uses:\s+actions\/download-artifact@v8/);
    expect(deployJobSection).toMatch(/digest-mismatch:\s+error/);
    expect(deployJobSection).not.toMatch(/npm run build/);
    expect(deployJobSection).not.toMatch(/build:pages/);

    // Pre-deploy gate and smoke test receive digest & publish mode expectations
    expect(deployJobSection).toMatch(/VERIFIED_PUBLISH_MODE:/);
    expect(deployJobSection).toMatch(/EXPECTED_BUILD_INFO_SHA256:/);
    expect(deployJobSection).toMatch(/EXPECTED_PUBLISH_MODE:/);
  });
});
