import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { validateBuildInfo, type GradatorBuildInfo } from './build-info-types.ts';

export const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
export const ARTIFACT_ID_PATTERN = /^[1-9]\d*$/;

const REQUIRED_TAR_ENTRIES: readonly string[] = [
  'index.html',
  '404.html',
  'llms.txt',
  'build-info.json',
  'docs/index.html',
  'docs/.well-known/agent-skills/index.json',
];

export interface InspectedPagesArtifactTar {
  readonly buildInfoRaw: string;
  readonly buildInfo: GradatorBuildInfo;
  readonly buildInfoSha256: string;
  readonly entryCount: number;
}

export interface RunArtifactMetadata {
  readonly id: string;
  readonly name: string;
  readonly digest: string | null;
}

export interface ResolveRunArtifactOptions {
  readonly repository: string;
  readonly runId: string;
  readonly artifactName: string;
  readonly token: string;
  readonly apiBaseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}

/**
 * `VERIFIED_DIRTY` を厳格に検証します。
 * 明示的に `"false"` の場合のみ許可し、欠損・空文字・`"true"`・大文字・その他すべての不正値を拒否します。
 */
export function parseStrictVerifiedDirty(
  raw: string | undefined,
): { readonly ok: true; readonly dirty: false } | { readonly ok: false; readonly reason: string } {
  if (raw === 'false') {
    return { ok: true, dirty: false };
  }
  if (raw === undefined || raw === '') {
    return {
      ok: false,
      reason: 'Missing VERIFIED_DIRTY metadata (must be explicitly "false").',
    };
  }
  if (raw === 'true') {
    return {
      ok: false,
      reason: 'Refusing to deploy dirty build artifact (VERIFIED_DIRTY="true").',
    };
  }
  return {
    ok: false,
    reason: `Invalid VERIFIED_DIRTY value "${raw}" (must be strictly "false").`,
  };
}

export function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function normalizeTarEntryPath(entry: string): string {
  return entry.replace(/^\.\//, '').replace(/\/+$/, '');
}

/**
 * `actions/upload-pages-artifact@v5` が生成した `artifact.tar` の中身を非破壊で検査し、
 * 実成果物に含まれる `build-info.json` の生バイト列・SHA-256 ダイジェスト・必須エントリ存在を検証します。
 */
export function inspectPagesArtifactTar(tarPath: string): InspectedPagesArtifactTar {
  if (!existsSync(tarPath) || !statSync(tarPath).isFile()) {
    throw new Error(`[artifact-provenance] Pages artifact archive not found at ${tarPath}.`);
  }

  const rawList = execFileSync('tar', ['-tf', tarPath], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const rawEntries = rawList
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const normalizedMap = new Map<string, string[]>();
  for (const entry of rawEntries) {
    const normalized = normalizeTarEntryPath(entry);
    const list = normalizedMap.get(normalized) ?? [];
    list.push(entry);
    normalizedMap.set(normalized, list);
  }

  for (const requiredEntry of REQUIRED_TAR_ENTRIES) {
    if (!normalizedMap.has(requiredEntry)) {
      throw new Error(
        `[artifact-provenance] Pages artifact archive is missing required file "${requiredEntry}".`,
      );
    }
  }

  const buildInfoEntries = normalizedMap.get('build-info.json') ?? [];
  if (buildInfoEntries.length !== 1) {
    throw new Error(
      `[artifact-provenance] Expected exactly 1 build-info.json entry in artifact archive, found ${String(buildInfoEntries.length)}.`,
    );
  }

  const exactBuildInfoEntry = buildInfoEntries[0]!;
  const buildInfoBuffer = execFileSync('tar', ['-xOf', tarPath, exactBuildInfoEntry], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const buildInfoRaw = buildInfoBuffer.toString('utf8');
  const buildInfoSha256 = sha256Hex(buildInfoBuffer);

  let parsed: unknown;
  try {
    parsed = JSON.parse(buildInfoRaw);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `[artifact-provenance] Failed to parse build-info.json inside artifact archive: ${message}`,
    );
  }

  const buildInfo = validateBuildInfo(parsed, `${tarPath}:${exactBuildInfoEntry}`);

  return {
    buildInfoRaw,
    buildInfo,
    buildInfoSha256,
    entryCount: rawEntries.length,
  };
}

/**
 * GitHub Actions Runs Artifacts API から、現在の workflow run で実際に `actions/deploy-pages` が
 * デプロイ対象として選択する artifact（`name=github-pages`）のメタデータと実 artifact ID を取得します。
 */
export async function resolveDeployedRunArtifact(
  options: ResolveRunArtifactOptions,
): Promise<RunArtifactMetadata> {
  const apiBase = (options.apiBaseUrl ?? 'https://api.github.com').replace(/\/+$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!options.repository.includes('/')) {
    throw new Error(`[artifact-provenance] Invalid repository "${options.repository}".`);
  }
  if (!ARTIFACT_ID_PATTERN.test(options.runId)) {
    throw new Error(`[artifact-provenance] Invalid runId "${options.runId}".`);
  }
  if (options.token.trim() === '') {
    throw new Error('[artifact-provenance] Missing GitHub token for artifact verification.');
  }

  const url = `${apiBase}/repos/${options.repository}/actions/runs/${options.runId}/artifacts?name=${encodeURIComponent(options.artifactName)}&per_page=100`;
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${options.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });

  if (!response.ok) {
    throw new Error(
      `[artifact-provenance] Failed to query workflow run artifacts (HTTP ${String(response.status)}).`,
    );
  }

  const payload = (await response.json()) as {
    readonly artifacts?: readonly {
      readonly id?: number;
      readonly name?: string;
      readonly expired?: boolean;
      readonly digest?: string | null;
    }[];
  };

  const activeMatching = (payload.artifacts ?? []).filter(
    (artifact) => artifact.name === options.artifactName && artifact.expired !== true,
  );

  if (activeMatching.length !== 1) {
    throw new Error(
      `[artifact-provenance] Expected exactly 1 active "${options.artifactName}" artifact in run ${options.runId}, found ${String(activeMatching.length)}.`,
    );
  }

  const artifact = activeMatching[0]!;
  if (typeof artifact.id !== 'number' || !Number.isInteger(artifact.id) || artifact.id <= 0) {
    throw new Error(
      `[artifact-provenance] Artifact "${options.artifactName}" returned invalid id: ${String(artifact.id)}.`,
    );
  }

  return {
    id: String(artifact.id),
    name: artifact.name ?? options.artifactName,
    digest: typeof artifact.digest === 'string' ? artifact.digest : null,
  };
}
