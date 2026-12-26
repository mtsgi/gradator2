import {
  angle,
  createColorHint,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  gradientPosition,
  horizontalEdgeOffset,
  hsl,
  length,
  linearAngleDirection,
  percentage,
  radialExtentSize,
  srgb,
  verticalKeyword,
  type Gradient,
} from '@gradator/core';
import { describe, expect, it } from 'vitest';
import {
  MAX_GRADIENT_STOPS,
  MAX_PRESET_COUNT,
  MAX_PRESET_JSON_BYTES,
  PRESET_EXPORT_FORMAT,
  PRESET_EXPORT_VERSION,
  PRESET_STORAGE_FORMAT,
  PRESET_STORAGE_VERSION,
  cloneGradient,
  isSameGradient,
  isSameUserPresetRecord,
  isValidIsoTimestamp,
  parsePresetExportJson,
  parseStoredPresetDocumentJson,
  validatePresetNameInput,
  validateUserPresetsForSave,
  type PresetExport,
  type StoredPresetDocument,
  type UserPreset,
} from './preset-schema.ts';

function makePreset(overrides: Partial<UserPreset> = {}): UserPreset {
  return {
    id: 'preset-1',
    name: 'Test Gradient',
    gradient: createLinearGradient({
      id: 'grad-1',
      repeating: false,
      direction: linearAngleDirection(angle(135, 'deg')),
      stops: [
        createColorStop({ id: 'stop-1', color: srgb(56, 189, 248, 1), position: percentage(0) }),
        createColorStop({ id: 'stop-2', color: srgb(139, 92, 246, 1), position: percentage(100) }),
      ],
    }),
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    favorite: false,
    ...overrides,
  };
}

describe('preset-schema', () => {
  it('validates ISO 8601 timestamps strictly including calendar validity', () => {
    expect(isValidIsoTimestamp('2026-12-25T12:34:56.789Z')).toBe(true);
    expect(isValidIsoTimestamp('2026-12-25T12:34:56+09:00')).toBe(true);
    expect(isValidIsoTimestamp('2026-02-30T00:00:00Z')).toBe(false);
    expect(isValidIsoTimestamp('2026-13-01T00:00:00Z')).toBe(false);
    expect(isValidIsoTimestamp('not-a-date')).toBe(false);
    expect(isValidIsoTimestamp(1234567890)).toBe(false);
  });

  it('validates preset names and rejects empty, overlong, or control characters', () => {
    expect(validatePresetNameInput('  Sunset Glow  ')).toEqual({ ok: true, name: 'Sunset Glow' });
    expect(validatePresetNameInput('<b>Not HTML</b>')).toEqual({
      ok: true,
      name: '<b>Not HTML</b>',
    });
    expect(validatePresetNameInput('   ').ok).toBe(false);
    expect(validatePresetNameInput('a'.repeat(101)).ok).toBe(false);
    expect(validatePresetNameInput('bad\nname').ok).toBe(false);
  });

  it('deep-clones all gradient kinds preserving omitted fields, mixed units, ColorHint, and precision', () => {
    const complexLinear: Gradient = createLinearGradient({
      id: 'lin-complex',
      repeating: true,
      stops: [
        createColorStop({
          id: 's1',
          color: srgb(10, 20, 30, 0.333333),
          position: length(12.5, 'px'),
        }),
        createColorHint({ id: 'h1', position: percentage(42.125) }),
        createColorStop({ id: 's2', color: hsl(210.25, 75.5, 50.125, 1) }),
      ],
    });
    const clonedLinear = cloneGradient(complexLinear);
    expect(clonedLinear).not.toBe(complexLinear);
    expect(clonedLinear.stops).not.toBe(complexLinear.stops);
    expect('direction' in clonedLinear).toBe(false);
    expect('position' in clonedLinear.stops[2]).toBe(false);
    expect(isSameGradient(complexLinear, clonedLinear)).toBe(true);

    const complexRadial: Gradient = createRadialGradient({
      id: 'rad-complex',
      repeating: false,
      shape: 'ellipse',
      size: radialExtentSize('closest-corner'),
      position: gradientPosition(
        horizontalEdgeOffset('right', length(16, 'px')),
        verticalKeyword('top'),
      ),
      stops: [
        createColorStop({ id: 'r1', color: srgb(0, 0, 0, 0), position: percentage(0) }),
        createColorStop({ id: 'r2', color: srgb(255, 255, 255, 1), position: length(8, 'rem') }),
      ],
    });
    const clonedRadial = cloneGradient(complexRadial);
    expect(isSameGradient(complexRadial, clonedRadial)).toBe(true);

    const complexConic: Gradient = createConicGradient({
      id: 'con-complex',
      repeating: true,
      angle: angle(1.5707963267948966, 'rad'),
      stops: [
        createColorStop({ id: 'c1', color: srgb(255, 0, 0, 1), position: angle(0, 'turn') }),
        createColorStop({ id: 'c2', color: srgb(0, 0, 255, 1), position: angle(0.25, 'turn') }),
      ],
    });
    const clonedConic = cloneGradient(complexConic);
    expect('position' in clonedConic).toBe(false);
    expect(isSameGradient(complexConic, clonedConic)).toBe(true);
  });

  it('detects any metadata or gradient difference in isSameUserPresetRecord', () => {
    const base = makePreset();
    expect(isSameUserPresetRecord(base, makePreset())).toBe(true);
    expect(isSameUserPresetRecord(base, makePreset({ favorite: true }))).toBe(false);
    expect(isSameUserPresetRecord(base, makePreset({ name: 'Other' }))).toBe(false);
    expect(
      isSameUserPresetRecord(base, makePreset({ updatedAt: '2026-12-25T10:00:01.000Z' })),
    ).toBe(false);
    expect(
      isSameUserPresetRecord(
        base,
        makePreset({
          gradient: createLinearGradient({
            id: 'grad-1',
            repeating: true,
            direction: linearAngleDirection(angle(135, 'deg')),
            stops: base.gradient.stops as never,
          }),
        }),
      ),
    ).toBe(false);
  });

  it('parses valid v1 PresetExport and preserves Core warnings without normalizing', () => {
    const unorderedGradient = createLinearGradient({
      id: 'grad-warn',
      repeating: false,
      direction: linearAngleDirection(angle(450, 'deg')),
      stops: [
        createColorStop({ id: 's1', color: srgb(255, 0, 0, 1), position: percentage(80) }),
        createColorStop({ id: 's2', color: srgb(0, 0, 255, 1), position: percentage(20) }),
      ],
    });
    const doc: PresetExport = {
      format: PRESET_EXPORT_FORMAT,
      version: PRESET_EXPORT_VERSION,
      exportedAt: '2026-12-25T12:00:00.000Z',
      presets: [makePreset({ id: 'warn-1', gradient: unorderedGradient })],
    };

    const parsed = parsePresetExportJson(JSON.stringify(doc));
    if (parsed.status !== 'ok') {
      throw new Error(`Expected ok status, got ${parsed.status}`);
    }
    expect(parsed.warningsByPresetId['warn-1']?.length).toBeGreaterThanOrEqual(2);
    expect(isSameGradient(parsed.document.presets[0].gradient, unorderedGradient)).toBe(true);
  });

  it('rejects duplicate IDs, invalid models, unknown properties, and future versions', () => {
    const duplicateDoc: PresetExport = {
      format: PRESET_EXPORT_FORMAT,
      version: 1,
      exportedAt: '2026-12-25T12:00:00.000Z',
      presets: [makePreset({ id: 'dup-id' }), makePreset({ id: 'dup-id', name: 'Second' })],
    };
    const dupRes = parsePresetExportJson(JSON.stringify(duplicateDoc));
    if (dupRes.status !== 'invalid') {
      throw new Error('Expected invalid duplicate ID result');
    }
    expect(dupRes.issues.some((i) => i.code === 'DUPLICATE_PRESET_ID')).toBe(true);

    const futureDoc = {
      format: PRESET_EXPORT_FORMAT,
      version: 2,
      exportedAt: '2026-12-25T12:00:00.000Z',
      presets: [],
    };
    const futureRes = parsePresetExportJson(JSON.stringify(futureDoc));
    if (futureRes.status !== 'future-version') {
      throw new Error('Expected future-version result');
    }
    expect(futureRes.detectedVersion).toBe(2);

    const extraKeyDoc = {
      format: PRESET_EXPORT_FORMAT,
      version: 1,
      exportedAt: '2026-12-25T12:00:00.000Z',
      presets: [],
      unexpected: true,
    };
    const extraRes = parsePresetExportJson(JSON.stringify(extraKeyDoc));
    if (extraRes.status !== 'invalid') {
      throw new Error('Expected invalid unknown property result');
    }
    expect(extraRes.issues.some((i) => i.code === 'UNKNOWN_PROPERTY')).toBe(true);

    const invalidGradientDoc = {
      format: PRESET_EXPORT_FORMAT,
      version: 1,
      exportedAt: '2026-12-25T12:00:00.000Z',
      presets: [
        makePreset({ id: 'ok-1' }),
        {
          ...makePreset({ id: 'bad-1' }),
          gradient: {
            kind: 'linear',
            id: 'bad',
            repeating: false,
            stops: [{ kind: 'color', id: 'only-one', color: srgb(0, 0, 0, 1) }],
          },
        },
      ],
    };
    const invalidGradRes = parsePresetExportJson(JSON.stringify(invalidGradientDoc));
    if (invalidGradRes.status !== 'invalid') {
      throw new Error('Expected invalid gradient result');
    }
    expect(invalidGradRes.issues.some((i) => i.code === 'INVALID_GRADIENT')).toBe(true);
  });

  it('rejects oversized JSON and enforces count/stop/byte limits on save', () => {
    const huge = ' '.repeat(MAX_PRESET_JSON_BYTES + 16);
    const sizeRes = parsePresetExportJson(huge);
    if (sizeRes.status !== 'invalid') {
      throw new Error('Expected size limit failure');
    }
    expect(sizeRes.issues[0]?.code).toBe('INPUT_SIZE_EXCEEDED');

    const tooManyPresets = Array.from({ length: MAX_PRESET_COUNT + 1 }, (_, idx) =>
      makePreset({ id: `p-${idx}`, name: `P ${idx}` }),
    );
    const saveCountRes = validateUserPresetsForSave(tooManyPresets, 1, '2026-12-25T12:00:00.000Z');
    if (saveCountRes.ok) {
      throw new Error('Expected count limit failure');
    }
    expect(saveCountRes.issues[0]?.code).toBe('PRESET_COUNT_EXCEEDED');

    const tooManyStops = createLinearGradient({
      id: 'many-stops',
      repeating: false,
      stops: Array.from({ length: MAX_GRADIENT_STOPS + 1 }, (_, idx) =>
        createColorStop({
          id: `s-${idx}`,
          color: srgb(10, 20, 30, 1),
          position: percentage(idx % 100),
        }),
      ),
    });
    const saveStopRes = validateUserPresetsForSave(
      [makePreset({ gradient: tooManyStops })],
      1,
      '2026-12-25T12:00:00.000Z',
    );
    if (saveStopRes.ok) {
      throw new Error('Expected stop limit failure');
    }
    expect(saveStopRes.issues[0]?.code).toBe('STOP_COUNT_EXCEEDED');

    // Byte-size limit enforced on save even when preset count & stop count are within bounds
    const denseStops = Array.from({ length: MAX_GRADIENT_STOPS }, (_, idx) =>
      createColorStop({
        id: `very-long-stop-identifier-padding-${'x'.repeat(24)}-${idx}`,
        color: srgb(123.456789, 234.567891, 45.678912, 0.987654),
        position: percentage(idx / 3),
      }),
    );
    const largePresets = Array.from({ length: 120 }, (_, idx) =>
      makePreset({
        id: `preset-large-${idx}`,
        name: `Large Preset ${idx}`,
        gradient: createLinearGradient({
          id: `grad-large-${idx}`,
          repeating: false,
          stops: denseStops,
        }),
      }),
    );
    const saveBytesRes = validateUserPresetsForSave(largePresets, 1, '2026-12-25T12:00:00.000Z');
    if (saveBytesRes.ok) {
      throw new Error('Expected serialized byte-size limit failure');
    }
    expect(saveBytesRes.issues[0]?.code).toBe('INPUT_SIZE_EXCEEDED');
  });

  it('validates StoredPresetDocument v1 and detects future storage versions', () => {
    const stored: StoredPresetDocument = {
      format: PRESET_STORAGE_FORMAT,
      version: PRESET_STORAGE_VERSION,
      revision: 3,
      updatedAt: '2026-12-25T12:00:00.000Z',
      presets: [makePreset()],
    };
    const parsed = parseStoredPresetDocumentJson(JSON.stringify(stored));
    if (parsed.status !== 'ok') {
      throw new Error('Expected valid stored document');
    }
    expect(parsed.document.revision).toBe(3);

    const futureStored = {
      ...stored,
      version: 3,
    };
    const futureRes = parseStoredPresetDocumentJson(JSON.stringify(futureStored));
    if (futureRes.status !== 'future-version') {
      throw new Error('Expected future-version stored document');
    }
    expect(futureRes.detectedVersion).toBe(3);
  });

  it('matches save-time size validation to exact pretty-printed export JSON near the 2 MiB boundary', () => {
    const denseStops = Array.from({ length: 100 }, (_, idx) =>
      createColorStop({
        id: `stop-id-pad-${idx}`,
        color: srgb(100, 150, 200, 1),
        position: percentage(idx),
      }),
    );

    // Binary search for exact preset count just under the 2 MiB formatted export limit
    const buildList = (count: number) =>
      Array.from({ length: count }, (_, idx) =>
        makePreset({
          id: `near-limit-${idx}`,
          name: `Near Limit ${idx}`,
          gradient: createLinearGradient({
            id: `grad-near-${idx}`,
            repeating: false,
            stops: denseStops,
          }),
        }),
      );

    let low = 1;
    let high = 120;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const res = validateUserPresetsForSave(buildList(mid), 1, '2026-12-25T12:00:00.000Z');
      if (res.ok) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }

    // `low` passes save validation AND its actual pretty-printed export MUST be <= 2 MiB and re-importable
    const acceptedList = buildList(low);
    const saveOk = validateUserPresetsForSave(acceptedList, 1, '2026-12-25T12:00:00.000Z');
    expect(saveOk.ok).toBe(true);

    const exportedJson = `${JSON.stringify(
      {
        format: PRESET_EXPORT_FORMAT,
        version: PRESET_EXPORT_VERSION,
        exportedAt: '2026-12-25T12:00:00.000Z',
        presets: acceptedList,
      } satisfies PresetExport,
      null,
      2,
    )}\n`;
    expect(new TextEncoder().encode(exportedJson).byteLength).toBeLessThanOrEqual(
      MAX_PRESET_JSON_BYTES,
    );
    const reimported = parsePresetExportJson(exportedJson);
    if (reimported.status !== 'ok') {
      throw new Error('Expected saved presets near 2 MiB to export and re-import cleanly');
    }
    expect(reimported.document.presets.length).toBe(low);

    // `low + 1` has compact JSON < 2 MiB, yet pretty-printed export > 2 MiB -> MUST be rejected at save time!
    const justOverList = buildList(low + 1);
    const compactBytes = new TextEncoder().encode(
      JSON.stringify({
        format: PRESET_EXPORT_FORMAT,
        version: PRESET_EXPORT_VERSION,
        exportedAt: '2026-12-25T12:00:00.000Z',
        presets: justOverList,
      }),
    ).byteLength;
    expect(compactBytes).toBeLessThan(MAX_PRESET_JSON_BYTES);

    const saveRejected = validateUserPresetsForSave(justOverList, 1, '2026-12-25T12:00:00.000Z');
    if (saveRejected.ok) {
      throw new Error('Expected list whose pretty-printed export exceeds 2 MiB to be rejected');
    }
    expect(saveRejected.issues[0]?.code).toBe('INPUT_SIZE_EXCEEDED');
  });

  it('classifies >2 MiB future-version storage and export documents as future-version instead of corrupted', () => {
    const bigPayload = 'x'.repeat(MAX_PRESET_JSON_BYTES + 4096);

    // version at start
    const bigFutureStart = JSON.stringify({
      format: PRESET_STORAGE_FORMAT,
      version: 2,
      revision: 1,
      updatedAt: '2026-12-25T12:00:00.000Z',
      presets: [],
      futureBlob: bigPayload,
    });
    const startRes = parseStoredPresetDocumentJson(bigFutureStart);
    if (startRes.status !== 'future-version') {
      throw new Error(`Expected future-version, got ${startRes.status}`);
    }
    expect(startRes.detectedVersion).toBe(2);

    // version at the very end (after >2 MiB payload)
    const bigFutureEnd = JSON.stringify({
      futureBlob: bigPayload,
      format: PRESET_STORAGE_FORMAT,
      version: 5,
    });
    const endRes = parseStoredPresetDocumentJson(bigFutureEnd);
    if (endRes.status !== 'future-version') {
      throw new Error(`Expected future-version when version is at end, got ${endRes.status}`);
    }
    expect(endRes.detectedVersion).toBe(5);

    // >2 MiB future-version export JSON
    const bigFutureExport = JSON.stringify({
      format: PRESET_EXPORT_FORMAT,
      version: 3,
      exportedAt: '2026-12-25T12:00:00.000Z',
      presets: [],
      futureBlob: bigPayload,
    });
    const exportRes = parsePresetExportJson(bigFutureExport);
    if (exportRes.status !== 'future-version') {
      throw new Error(`Expected future-version export, got ${exportRes.status}`);
    }
    expect(exportRes.detectedVersion).toBe(3);
  });
});
