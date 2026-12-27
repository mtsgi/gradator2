export const PUBLISH_CONFIG_RELATIVE_PATH = '.github/pages-publish.json';
export const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/;

export type PagesPublishMode = 'auto' | 'pinned';

export interface PagesPublishConfig {
  readonly version: 1;
  readonly mode: PagesPublishMode;
  readonly pinnedSha: string | null;
  readonly note?: string;
}

export function isFullCommitSha(value: string): boolean {
  return COMMIT_SHA_PATTERN.test(value);
}

export function validatePagesPublishConfig(
  value: unknown,
  sourceLabel: string = PUBLISH_CONFIG_RELATIVE_PATH,
): PagesPublishConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`[publish-config] ${sourceLabel} must be a JSON object.`);
  }

  const record = value as Record<string, unknown>;
  if (record.version !== 1) {
    throw new Error(
      `[publish-config] ${sourceLabel} has unsupported version: ${JSON.stringify(record.version)} (expected 1).`,
    );
  }

  if (record.mode !== 'auto' && record.mode !== 'pinned') {
    throw new Error(
      `[publish-config] ${sourceLabel} has invalid mode: ${JSON.stringify(record.mode)} (expected "auto" or "pinned").`,
    );
  }

  if (record.note !== undefined && typeof record.note !== 'string') {
    throw new Error(`[publish-config] ${sourceLabel} "note" must be a string when provided.`);
  }

  if (record.mode === 'auto') {
    if (record.pinnedSha !== null) {
      throw new Error(
        `[publish-config] ${sourceLabel} must set "pinnedSha" to null when mode is "auto".`,
      );
    }
    return {
      version: 1,
      mode: 'auto',
      pinnedSha: null,
      ...(record.note !== undefined ? { note: record.note } : {}),
    };
  }

  if (typeof record.pinnedSha !== 'string' || !isFullCommitSha(record.pinnedSha)) {
    throw new Error(
      `[publish-config] ${sourceLabel} must specify a 40-character lowercase hex "pinnedSha" when mode is "pinned".`,
    );
  }

  return {
    version: 1,
    mode: 'pinned',
    pinnedSha: record.pinnedSha,
    ...(record.note !== undefined ? { note: record.note } : {}),
  };
}

export function parsePagesPublishConfig(
  rawJson: string,
  sourceLabel: string = PUBLISH_CONFIG_RELATIVE_PATH,
): PagesPublishConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`[publish-config] Failed to parse ${sourceLabel} as JSON: ${message}`);
  }
  return validatePagesPublishConfig(parsed, sourceLabel);
}
