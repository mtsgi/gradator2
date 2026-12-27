import { describe, expect, it } from 'vitest';
import { isFullCommitSha, parsePagesPublishConfig } from './publish-config.ts';

const VALID_SHA = '6343311aabbccddeeff00112233445566778899a';

describe('publish-config', () => {
  it('accepts valid auto and pinned configurations', () => {
    const autoCfg = parsePagesPublishConfig(
      JSON.stringify({ version: 1, mode: 'auto', pinnedSha: null, note: 'default' }),
    );
    expect(autoCfg).toEqual({ version: 1, mode: 'auto', pinnedSha: null, note: 'default' });

    const pinnedCfg = parsePagesPublishConfig(
      JSON.stringify({ version: 1, mode: 'pinned', pinnedSha: VALID_SHA }),
    );
    expect(pinnedCfg).toEqual({ version: 1, mode: 'pinned', pinnedSha: VALID_SHA });
    expect(isFullCommitSha(VALID_SHA)).toBe(true);
  });

  it('rejects malformed JSON, unsupported versions, and invalid mode/pinnedSha combinations', () => {
    expect(() => parsePagesPublishConfig('{ invalid')).toThrow(/parse/i);
    expect(() => parsePagesPublishConfig('[]')).toThrow(/JSON object/i);
    expect(() =>
      parsePagesPublishConfig(JSON.stringify({ version: 2, mode: 'auto', pinnedSha: null })),
    ).toThrow(/unsupported version/i);
    expect(() =>
      parsePagesPublishConfig(JSON.stringify({ version: 1, mode: 'manual', pinnedSha: null })),
    ).toThrow(/invalid mode/i);
    expect(() =>
      parsePagesPublishConfig(JSON.stringify({ version: 1, mode: 'auto', pinnedSha: VALID_SHA })),
    ).toThrow(/null when mode is "auto"/i);
    expect(() =>
      parsePagesPublishConfig(JSON.stringify({ version: 1, mode: 'pinned', pinnedSha: null })),
    ).toThrow(/40-character lowercase hex/i);
    expect(() =>
      parsePagesPublishConfig(
        JSON.stringify({ version: 1, mode: 'pinned', pinnedSha: VALID_SHA.toUpperCase() }),
      ),
    ).toThrow(/40-character lowercase hex/i);
    expect(() =>
      parsePagesPublishConfig(JSON.stringify({ version: 1, mode: 'pinned', pinnedSha: '6343311' })),
    ).toThrow(/40-character lowercase hex/i);
  });
});
