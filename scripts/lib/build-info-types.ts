import { isFullCommitSha } from './publish-config.ts';

export type BuildPublishMode = 'auto' | 'pinned' | 'pr' | 'branch' | 'local';

export interface GradatorBuildInfo {
  readonly schemaVersion: 1;
  readonly commitSha: string;
  readonly shortSha: string;
  readonly commitUrl: string;
  readonly dirty: boolean;
  readonly builtAt: string;
  readonly releaseStatus: 'development';
  readonly npmPublished: false;
  readonly publishMode: BuildPublishMode;
  readonly targetRef: string;
  readonly packages: {
    readonly core: string;
    readonly css: string;
    readonly web: string;
    readonly docs: string;
  };
  readonly site: {
    readonly origin: string;
    readonly basePath: string;
    readonly editorUrl: string;
    readonly docsUrl: string;
  };
}

const VALID_PUBLISH_MODES = new Set<BuildPublishMode>(['auto', 'pinned', 'pr', 'branch', 'local']);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function validateBuildInfo(
  value: unknown,
  sourceLabel = 'build-info.json',
): GradatorBuildInfo {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`[build-info] ${sourceLabel} must be a JSON object.`);
  }

  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== 1) {
    throw new Error(`[build-info] ${sourceLabel} must have schemaVersion 1.`);
  }

  if (typeof record.commitSha !== 'string' || !isFullCommitSha(record.commitSha)) {
    throw new Error(
      `[build-info] ${sourceLabel} has invalid commitSha: ${String(record.commitSha)}`,
    );
  }

  const expectedShort = record.commitSha.slice(0, 7);
  if (record.shortSha !== expectedShort) {
    throw new Error(
      `[build-info] ${sourceLabel} shortSha "${String(record.shortSha)}" does not match commitSha "${expectedShort}".`,
    );
  }

  if (
    !isNonEmptyString(record.commitUrl) ||
    !record.commitUrl.endsWith(`/commit/${record.commitSha}`)
  ) {
    throw new Error(
      `[build-info] ${sourceLabel} commitUrl must end with /commit/${record.commitSha}.`,
    );
  }

  if (typeof record.dirty !== 'boolean') {
    throw new Error(`[build-info] ${sourceLabel} dirty flag must be a boolean.`);
  }

  if (!isNonEmptyString(record.builtAt) || Number.isNaN(Date.parse(record.builtAt))) {
    throw new Error(`[build-info] ${sourceLabel} builtAt must be a valid ISO-8601 timestamp.`);
  }

  if (record.releaseStatus !== 'development') {
    throw new Error(`[build-info] ${sourceLabel} releaseStatus must be "development".`);
  }

  if (record.npmPublished !== false) {
    throw new Error(
      `[build-info] ${sourceLabel} npmPublished must be false while unpublished on npm.`,
    );
  }

  if (
    typeof record.publishMode !== 'string' ||
    !VALID_PUBLISH_MODES.has(record.publishMode as BuildPublishMode)
  ) {
    throw new Error(
      `[build-info] ${sourceLabel} has invalid publishMode: ${String(record.publishMode)}`,
    );
  }

  if (!isNonEmptyString(record.targetRef)) {
    throw new Error(`[build-info] ${sourceLabel} targetRef must be a non-empty string.`);
  }

  const packages = record.packages as Record<string, unknown> | undefined;
  if (
    typeof packages !== 'object' ||
    packages === null ||
    !isNonEmptyString(packages.core) ||
    !isNonEmptyString(packages.css) ||
    !isNonEmptyString(packages.web) ||
    !isNonEmptyString(packages.docs)
  ) {
    throw new Error(`[build-info] ${sourceLabel} packages versions are incomplete.`);
  }

  const site = record.site as Record<string, unknown> | undefined;
  if (
    typeof site !== 'object' ||
    site === null ||
    !isNonEmptyString(site.origin) ||
    !isNonEmptyString(site.basePath) ||
    !isNonEmptyString(site.editorUrl) ||
    !isNonEmptyString(site.docsUrl)
  ) {
    throw new Error(`[build-info] ${sourceLabel} site metadata is incomplete.`);
  }

  return {
    schemaVersion: 1,
    commitSha: record.commitSha,
    shortSha: record.shortSha,
    commitUrl: record.commitUrl,
    dirty: record.dirty,
    builtAt: record.builtAt,
    releaseStatus: 'development',
    npmPublished: false,
    publishMode: record.publishMode as BuildPublishMode,
    targetRef: record.targetRef,
    packages: {
      core: packages.core,
      css: packages.css,
      web: packages.web,
      docs: packages.docs,
    },
    site: {
      origin: site.origin,
      basePath: site.basePath,
      editorUrl: site.editorUrl,
      docsUrl: site.docsUrl,
    },
  };
}

export function formatShortCommitTag(info: Pick<GradatorBuildInfo, 'shortSha' | 'dirty'>): string {
  return info.dirty ? `${info.shortSha}-dirty` : info.shortSha;
}

export function formatPublishModeLabel(mode: BuildPublishMode, locale: 'ja' | 'en'): string {
  if (locale === 'ja') {
    switch (mode) {
      case 'auto':
        return 'Auto（master 自動公開）';
      case 'pinned':
        return 'Pinned（固定版）';
      case 'pr':
        return 'PR 検証ビルド';
      case 'branch':
        return 'ブランチ検証ビルド';
      case 'local':
        return 'ローカルビルド';
    }
  }
  switch (mode) {
    case 'auto':
      return 'Auto (master)';
    case 'pinned':
      return 'Pinned';
    case 'pr':
      return 'PR verification';
    case 'branch':
      return 'Branch verification';
    case 'local':
      return 'Local build';
  }
}
