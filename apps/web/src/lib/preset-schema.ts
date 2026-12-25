import {
  createColorHint,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  gradientPosition,
  horizontalEdgeOffset,
  horizontalKeyword,
  hsl,
  linearAngleDirection,
  linearSideOrCornerDirection,
  positionValue,
  radialExtentSize,
  circleRadialRadiusSize,
  ellipseRadialRadiiSize,
  srgb,
  validateGradient,
  verticalEdgeOffset,
  verticalKeyword,
  type Angle,
  type Color,
  type ConicGradientStop,
  type Gradient,
  type GradientPosition,
  type GradientStop,
  type GradientValidationWarning,
  type HorizontalPosition,
  type Length,
  type LengthPercentage,
  type LinearDirection,
  type LinearGradientStop,
  type RadialGradientStop,
  type RadialSize,
  type StopPosition,
  type VerticalPosition,
} from '@gradator/core';
import { isSameColorValue } from './color-adapter.ts';

export const PRESET_EXPORT_FORMAT = 'gradator-presets' as const;
export const PRESET_EXPORT_VERSION = 1 as const;

export const PRESET_STORAGE_FORMAT = 'gradator-preset-storage' as const;
export const PRESET_STORAGE_VERSION = 1 as const;

export const MAX_PRESET_JSON_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_FUTURE_PROBE_BYTES = 16 * 1024 * 1024; // 16 MiB safe JSON.parse probe bound
const FUTURE_PROBE_EDGE_CHARS = 8192;
export const MAX_PRESET_COUNT = 500;
export const MAX_GRADIENT_STOPS = 256;
export const MAX_PRESET_NAME_LENGTH = 100;
export const MAX_PRESET_ID_LENGTH = 128;

export function formatPresetExportDocument(doc: PresetExport): string {
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function detectFutureVersionInOversizedText(
  rawText: string,
  expectedFormat: string,
  currentVersion: number,
): number | null {
  const byteSize = getUtf8ByteLength(rawText);

  if (byteSize <= MAX_FUTURE_PROBE_BYTES) {
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (
        isPlainObject(parsed) &&
        parsed.format === expectedFormat &&
        typeof parsed.version === 'number' &&
        Number.isInteger(parsed.version) &&
        parsed.version > currentVersion
      ) {
        return parsed.version;
      }
      return null;
    } catch {
      // Fall through to bounded edge regex probe below
    }
  }

  // Bounded head+tail probe for extreme synthetic inputs exceeding MAX_FUTURE_PROBE_BYTES
  const head = rawText.slice(0, FUTURE_PROBE_EDGE_CHARS);
  const tail =
    rawText.length > FUTURE_PROBE_EDGE_CHARS ? rawText.slice(-FUTURE_PROBE_EDGE_CHARS) : '';
  const sample = `${head}\n${tail}`;
  const formatPattern = new RegExp(`"format"\\s*:\\s*"${expectedFormat}"`);
  if (!formatPattern.test(sample)) {
    return null;
  }
  const versionMatch = /"version"\s*:\s*(\d+)/.exec(sample);
  if (!versionMatch) {
    return null;
  }
  const parsedVersion = Number(versionMatch[1]);
  if (Number.isSafeInteger(parsedVersion) && parsedVersion > currentVersion) {
    return parsedVersion;
  }
  return null;
}

export interface UserPreset {
  readonly id: string;
  readonly name: string;
  readonly gradient: Gradient;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly favorite: boolean;
}

export interface BuiltinPreset {
  readonly id: string;
  readonly name: string;
  readonly gradient: Gradient;
  readonly readonly: true;
  readonly summary: string;
}

export interface PresetExport {
  readonly format: typeof PRESET_EXPORT_FORMAT;
  readonly version: typeof PRESET_EXPORT_VERSION;
  readonly exportedAt: string;
  readonly presets: readonly UserPreset[];
}

export interface StoredPresetDocument {
  readonly format: typeof PRESET_STORAGE_FORMAT;
  readonly version: typeof PRESET_STORAGE_VERSION;
  readonly revision: number;
  readonly updatedAt: string;
  readonly presets: readonly UserPreset[];
}

export type PresetSchemaErrorCode =
  | 'INPUT_SIZE_EXCEEDED'
  | 'INVALID_JSON'
  | 'INVALID_DOCUMENT'
  | 'INVALID_FORMAT'
  | 'INVALID_VERSION'
  | 'UNKNOWN_FUTURE_VERSION'
  | 'INVALID_REVISION'
  | 'INVALID_TIMESTAMP'
  | 'INVALID_PRESETS_ARRAY'
  | 'PRESET_COUNT_EXCEEDED'
  | 'UNKNOWN_PROPERTY'
  | 'INVALID_PRESET_RECORD'
  | 'INVALID_PRESET_ID'
  | 'DUPLICATE_PRESET_ID'
  | 'INVALID_PRESET_NAME'
  | 'INVALID_FAVORITE'
  | 'STOP_COUNT_EXCEEDED'
  | 'INVALID_GRADIENT';

export interface PresetSchemaIssue {
  readonly code: PresetSchemaErrorCode;
  readonly path: string;
  readonly message: string;
  readonly presetIndex?: number;
  readonly presetId?: string;
  readonly coreCode?: string;
}

export type PresetExportParseResult =
  | {
      readonly status: 'ok';
      readonly document: PresetExport;
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
    }
  | {
      readonly status: 'future-version';
      readonly detectedVersion: number;
      readonly issues: readonly PresetSchemaIssue[];
    }
  | {
      readonly status: 'invalid';
      readonly issues: readonly PresetSchemaIssue[];
    };

export type StoredPresetDocumentParseResult =
  | {
      readonly status: 'ok';
      readonly document: StoredPresetDocument;
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
    }
  | {
      readonly status: 'future-version';
      readonly detectedVersion: number;
      readonly issues: readonly PresetSchemaIssue[];
    }
  | {
      readonly status: 'invalid';
      readonly issues: readonly PresetSchemaIssue[];
    };

export type PresetSaveValidationResult =
  | {
      readonly ok: true;
      readonly presets: readonly UserPreset[];
      readonly warningsByPresetId: Readonly<Record<string, readonly GradientValidationWarning[]>>;
    }
  | {
      readonly ok: false;
      readonly issues: readonly PresetSchemaIssue[];
    };

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const ISO_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?:Z|([+-])(\d{2}):(\d{2}))$/;

const EXPORT_ALLOWED_KEYS = new Set(['format', 'version', 'exportedAt', 'presets']);
const STORAGE_ALLOWED_KEYS = new Set(['format', 'version', 'revision', 'updatedAt', 'presets']);
const PRESET_ALLOWED_KEYS = new Set([
  'id',
  'name',
  'gradient',
  'createdAt',
  'updatedAt',
  'favorite',
]);

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function getUtf8ByteLength(value: string): number {
  if (utf8Encoder !== null) {
    return utf8Encoder.encode(value).byteLength;
  }
  // Fallback UTF-8 byte count
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = ISO_TIMESTAMP_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  if (hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    return false;
  }
  if (match[8] !== undefined) {
    const tzHour = Number(match[9]);
    const tzMinute = Number(match[10]);
    if (tzHour > 23 || tzMinute > 59) {
      return false;
    }
  }
  return Number.isFinite(Date.parse(value));
}

export function validatePresetNameInput(
  rawName: string,
): { readonly ok: true; readonly name: string } | { readonly ok: false; readonly message: string } {
  if (CONTROL_CHAR_REGEX.test(rawName)) {
    return { ok: false, message: 'プリセット名に制御文字は使用できません。' };
  }
  const trimmed = rawName.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: 'プリセット名を入力してください。' };
  }
  if (trimmed.length > MAX_PRESET_NAME_LENGTH) {
    return {
      ok: false,
      message: `プリセット名は ${MAX_PRESET_NAME_LENGTH} 文字以内で入力してください。`,
    };
  }
  return { ok: true, name: trimmed };
}

function isSameUnitValue(
  a: Angle | Length | LengthPercentage | StopPosition | undefined,
  b: Angle | Length | LengthPercentage | StopPosition | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined) {
    return false;
  }
  return a.unit === b.unit && Object.is(a.value, b.value);
}

function isSameLinearDirection(
  a: LinearDirection | undefined,
  b: LinearDirection | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined || a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'angle' && b.kind === 'angle') {
    return isSameUnitValue(a.angle, b.angle);
  }
  if (a.kind === 'side-or-corner' && b.kind === 'side-or-corner') {
    return a.to === b.to;
  }
  return false;
}

function isSameHorizontalPosition(a: HorizontalPosition, b: HorizontalPosition): boolean {
  if (a === b) {
    return true;
  }
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'value' && b.kind === 'value') {
    return isSameUnitValue(a.value, b.value);
  }
  if (a.kind === 'keyword' && b.kind === 'keyword') {
    return a.keyword === b.keyword;
  }
  if (a.kind === 'edge-offset' && b.kind === 'edge-offset') {
    return a.edge === b.edge && isSameUnitValue(a.offset, b.offset);
  }
  return false;
}

function isSameVerticalPosition(a: VerticalPosition, b: VerticalPosition): boolean {
  if (a === b) {
    return true;
  }
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'value' && b.kind === 'value') {
    return isSameUnitValue(a.value, b.value);
  }
  if (a.kind === 'keyword' && b.kind === 'keyword') {
    return a.keyword === b.keyword;
  }
  if (a.kind === 'edge-offset' && b.kind === 'edge-offset') {
    return a.edge === b.edge && isSameUnitValue(a.offset, b.offset);
  }
  return false;
}

function isSameGradientPosition(
  a: GradientPosition | undefined,
  b: GradientPosition | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined) {
    return false;
  }
  return isSameHorizontalPosition(a.x, b.x) && isSameVerticalPosition(a.y, b.y);
}

function isSameRadialSize(a: RadialSize | undefined, b: RadialSize | undefined): boolean {
  if (a === b) {
    return true;
  }
  if (a === undefined || b === undefined || a.kind !== b.kind) {
    return false;
  }
  if (a.kind === 'extent' && b.kind === 'extent') {
    return a.extent === b.extent;
  }
  if (a.kind === 'length' && b.kind === 'length') {
    return isSameUnitValue(a.radius, b.radius);
  }
  if (a.kind === 'radii' && b.kind === 'radii') {
    return isSameUnitValue(a.x, b.x) && isSameUnitValue(a.y, b.y);
  }
  return false;
}

function isSameStop(a: GradientStop, b: GradientStop): boolean {
  if (a === b) {
    return true;
  }
  if (a.id !== b.id || a.kind !== b.kind) {
    return false;
  }
  if (!isSameUnitValue(a.position, b.position)) {
    return false;
  }
  if (a.kind === 'color' && b.kind === 'color') {
    return isSameColorValue(a.color, b.color);
  }
  return true;
}

/**
 * Structural value equality for two immutable `@gradator/core` Gradients.
 * Preserves exact unit, numeric value (`Object.is`), omitted fields, and Stop/Hint order & IDs.
 */
export function isSameGradient(a: Gradient, b: Gradient): boolean {
  if (a === b) {
    return true;
  }
  if (a.id !== b.id || a.kind !== b.kind || a.repeating !== b.repeating) {
    return false;
  }
  if (a.stops.length !== b.stops.length) {
    return false;
  }

  if (a.kind === 'linear' && b.kind === 'linear') {
    if (!isSameLinearDirection(a.direction, b.direction)) {
      return false;
    }
  } else if (a.kind === 'radial' && b.kind === 'radial') {
    if (
      a.shape !== b.shape ||
      !isSameRadialSize(a.size, b.size) ||
      !isSameGradientPosition(a.position, b.position)
    ) {
      return false;
    }
  } else if (a.kind === 'conic' && b.kind === 'conic') {
    if (!isSameUnitValue(a.angle, b.angle) || !isSameGradientPosition(a.position, b.position)) {
      return false;
    }
  }

  for (let i = 0; i < a.stops.length; i += 1) {
    if (!isSameStop(a.stops[i], b.stops[i])) {
      return false;
    }
  }

  return true;
}

export function isSameUserPresetRecord(a: UserPreset, b: UserPreset): boolean {
  if (a === b) {
    return true;
  }
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.favorite === b.favorite &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt &&
    isSameGradient(a.gradient, b.gradient)
  );
}

function cloneColor(color: Color): Color {
  if (color.space === 'srgb') {
    return srgb(color.r, color.g, color.b, color.alpha);
  }
  return hsl(color.h, color.s, color.l, color.alpha);
}

function cloneLength(value: Length): Length {
  return { value: value.value, unit: value.unit };
}

function cloneLengthPercentage(value: LengthPercentage): LengthPercentage {
  return { value: value.value, unit: value.unit };
}

function cloneAngle(value: Angle): Angle {
  return { value: value.value, unit: value.unit };
}

function cloneStopPosition<TPosition extends StopPosition>(position: TPosition): TPosition {
  return { value: position.value, unit: position.unit } as TPosition;
}

function cloneHorizontalPosition(pos: HorizontalPosition): HorizontalPosition {
  if (pos.kind === 'value') {
    return positionValue(cloneLengthPercentage(pos.value));
  }
  if (pos.kind === 'keyword') {
    return horizontalKeyword(pos.keyword);
  }
  return horizontalEdgeOffset(pos.edge, cloneLengthPercentage(pos.offset));
}

function cloneVerticalPosition(pos: VerticalPosition): VerticalPosition {
  if (pos.kind === 'value') {
    return positionValue(cloneLengthPercentage(pos.value));
  }
  if (pos.kind === 'keyword') {
    return verticalKeyword(pos.keyword);
  }
  return verticalEdgeOffset(pos.edge, cloneLengthPercentage(pos.offset));
}

function cloneGradientPosition(pos: GradientPosition): GradientPosition {
  return gradientPosition(cloneHorizontalPosition(pos.x), cloneVerticalPosition(pos.y));
}

function cloneRadialSize(size: RadialSize): RadialSize {
  if (size.kind === 'extent') {
    return radialExtentSize(size.extent);
  }
  if (size.kind === 'length') {
    return circleRadialRadiusSize(cloneLength(size.radius));
  }
  return ellipseRadialRadiiSize(cloneLengthPercentage(size.x), cloneLengthPercentage(size.y));
}

function cloneStop<TPosition extends StopPosition>(
  stop: GradientStop<TPosition>,
): GradientStop<TPosition> {
  if (stop.kind === 'hint') {
    return createColorHint({
      id: stop.id,
      position: cloneStopPosition(stop.position),
    });
  }
  if (stop.position === undefined) {
    return createColorStop({
      id: stop.id,
      color: cloneColor(stop.color),
    });
  }
  return createColorStop({
    id: stop.id,
    color: cloneColor(stop.color),
    position: cloneStopPosition(stop.position),
  });
}

/**
 * Produces a fully independent deep snapshot of a validated `@gradator/core` Gradient
 * without normalizing numbers, units, omitted fields, color spaces, or Stop/Hint order & IDs.
 */
export function cloneGradient(gradient: Gradient): Gradient {
  if (gradient.kind === 'linear') {
    const direction: LinearDirection | undefined =
      gradient.direction === undefined
        ? undefined
        : gradient.direction.kind === 'angle'
          ? linearAngleDirection(cloneAngle(gradient.direction.angle))
          : linearSideOrCornerDirection(gradient.direction.to);
    return createLinearGradient({
      id: gradient.id,
      repeating: gradient.repeating,
      ...(direction === undefined ? {} : { direction }),
      stops: gradient.stops.map((stop) => cloneStop(stop)) as LinearGradientStop[],
    });
  }

  if (gradient.kind === 'radial') {
    const position =
      gradient.position === undefined ? undefined : cloneGradientPosition(gradient.position);
    const size = gradient.size === undefined ? undefined : cloneRadialSize(gradient.size);
    const stops = gradient.stops.map((stop) => cloneStop(stop)) as RadialGradientStop[];

    if (gradient.shape === 'circle') {
      return createRadialGradient({
        id: gradient.id,
        repeating: gradient.repeating,
        shape: 'circle',
        ...(size !== undefined && size.kind !== 'radii' ? { size } : {}),
        ...(position === undefined ? {} : { position }),
        stops,
      });
    }
    if (gradient.shape === 'ellipse') {
      return createRadialGradient({
        id: gradient.id,
        repeating: gradient.repeating,
        shape: 'ellipse',
        ...(size !== undefined && size.kind !== 'length' ? { size } : {}),
        ...(position === undefined ? {} : { position }),
        stops,
      });
    }
    return createRadialGradient({
      id: gradient.id,
      repeating: gradient.repeating,
      ...(size === undefined ? {} : { size }),
      ...(position === undefined ? {} : { position }),
      stops,
    });
  }

  return createConicGradient({
    id: gradient.id,
    repeating: gradient.repeating,
    ...(gradient.angle === undefined ? {} : { angle: cloneAngle(gradient.angle) }),
    ...(gradient.position === undefined
      ? {}
      : { position: cloneGradientPosition(gradient.position) }),
    stops: gradient.stops.map((stop) => cloneStop(stop)) as ConicGradientStop[],
  });
}

export function cloneUserPreset(preset: UserPreset): UserPreset {
  return {
    id: preset.id,
    name: preset.name,
    gradient: cloneGradient(preset.gradient),
    createdAt: preset.createdAt,
    updatedAt: preset.updatedAt,
    favorite: preset.favorite,
  };
}

let fallbackIdCounter = 0;

export function generateUserPresetId(existingIds?: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 32; attempt += 1) {
    let candidate: string;
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      candidate = `preset-${crypto.randomUUID()}`;
    } else {
      fallbackIdCounter += 1;
      const rand = Math.random().toString(36).slice(2, 10);
      candidate = `preset-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}-${rand}`;
    }
    if (!existingIds || !existingIds.has(candidate)) {
      return candidate;
    }
  }
  fallbackIdCounter += 1;
  return `preset-${Date.now().toString(36)}-${fallbackIdCounter.toString(36)}`;
}

function checkUnknownKeys(
  record: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  pathPrefix: string,
  issues: PresetSchemaIssue[],
  presetIndex?: number,
  presetId?: string,
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      issues.push({
        code: 'UNKNOWN_PROPERTY',
        path: pathPrefix ? `${pathPrefix}.${key}` : key,
        message: `未知のプロパティ "${key}" が含まれています。`,
        ...(presetIndex === undefined ? {} : { presetIndex }),
        ...(presetId === undefined ? {} : { presetId }),
      });
    }
  }
}

function validateUserPresetArray(
  rawPresets: unknown,
  issues: PresetSchemaIssue[],
): {
  readonly presets: UserPreset[];
  readonly warningsByPresetId: Record<string, readonly GradientValidationWarning[]>;
} {
  const presets: UserPreset[] = [];
  const warningsByPresetId: Record<string, readonly GradientValidationWarning[]> = {};

  if (!Array.isArray(rawPresets)) {
    issues.push({
      code: 'INVALID_PRESETS_ARRAY',
      path: 'presets',
      message: 'presets は配列である必要があります。',
    });
    return { presets, warningsByPresetId };
  }

  if (rawPresets.length > MAX_PRESET_COUNT) {
    issues.push({
      code: 'PRESET_COUNT_EXCEEDED',
      path: 'presets',
      message: `プリセット件数が上限（${MAX_PRESET_COUNT} 件）を超えています（${rawPresets.length} 件）。`,
    });
    return { presets, warningsByPresetId };
  }

  const seenIds = new Set<string>();

  for (let i = 0; i < rawPresets.length; i += 1) {
    const pathPrefix = `presets[${i}]`;
    if (!Object.hasOwn(rawPresets, i)) {
      issues.push({
        code: 'INVALID_PRESET_RECORD',
        path: pathPrefix,
        message: `presets[${i}] が欠損しています。`,
        presetIndex: i,
      });
      continue;
    }

    const rawItem = rawPresets[i];
    if (!isPlainObject(rawItem)) {
      issues.push({
        code: 'INVALID_PRESET_RECORD',
        path: pathPrefix,
        message: `presets[${i}] はオブジェクトである必要があります。`,
        presetIndex: i,
      });
      continue;
    }

    const issueCountBefore = issues.length;
    const rawId = rawItem.id;
    const idForContext = typeof rawId === 'string' ? rawId : undefined;

    checkUnknownKeys(rawItem, PRESET_ALLOWED_KEYS, pathPrefix, issues, i, idForContext);

    if (
      typeof rawId !== 'string' ||
      rawId.length === 0 ||
      rawId.trim() !== rawId ||
      rawId.length > MAX_PRESET_ID_LENGTH ||
      CONTROL_CHAR_REGEX.test(rawId)
    ) {
      issues.push({
        code: 'INVALID_PRESET_ID',
        path: `${pathPrefix}.id`,
        message: `プリセット ID が不正です（1〜${MAX_PRESET_ID_LENGTH} 文字、前後空白・制御文字不可）。`,
        presetIndex: i,
        ...(idForContext === undefined ? {} : { presetId: idForContext }),
      });
    } else if (seenIds.has(rawId)) {
      issues.push({
        code: 'DUPLICATE_PRESET_ID',
        path: `${pathPrefix}.id`,
        message: `プリセット ID "${rawId}" が重複しています。`,
        presetIndex: i,
        presetId: rawId,
      });
    } else {
      seenIds.add(rawId);
    }

    const rawName = rawItem.name;
    if (
      typeof rawName !== 'string' ||
      rawName.trim().length === 0 ||
      rawName.length > MAX_PRESET_NAME_LENGTH ||
      CONTROL_CHAR_REGEX.test(rawName)
    ) {
      issues.push({
        code: 'INVALID_PRESET_NAME',
        path: `${pathPrefix}.name`,
        message: `プリセット名が不正です（1〜${MAX_PRESET_NAME_LENGTH} 文字の非空文字列、制御文字不可）。`,
        presetIndex: i,
        ...(idForContext === undefined ? {} : { presetId: idForContext }),
      });
    }

    if (!isValidIsoTimestamp(rawItem.createdAt)) {
      issues.push({
        code: 'INVALID_TIMESTAMP',
        path: `${pathPrefix}.createdAt`,
        message: 'createdAt は有効な ISO 8601 日時文字列である必要があります。',
        presetIndex: i,
        ...(idForContext === undefined ? {} : { presetId: idForContext }),
      });
    }

    if (!isValidIsoTimestamp(rawItem.updatedAt)) {
      issues.push({
        code: 'INVALID_TIMESTAMP',
        path: `${pathPrefix}.updatedAt`,
        message: 'updatedAt は有効な ISO 8601 日時文字列である必要があります。',
        presetIndex: i,
        ...(idForContext === undefined ? {} : { presetId: idForContext }),
      });
    }

    if (typeof rawItem.favorite !== 'boolean') {
      issues.push({
        code: 'INVALID_FAVORITE',
        path: `${pathPrefix}.favorite`,
        message: 'favorite は boolean である必要があります。',
        presetIndex: i,
        ...(idForContext === undefined ? {} : { presetId: idForContext }),
      });
    }

    const rawGradient = rawItem.gradient;
    if (
      isPlainObject(rawGradient) &&
      Array.isArray(rawGradient.stops) &&
      rawGradient.stops.length > MAX_GRADIENT_STOPS
    ) {
      issues.push({
        code: 'STOP_COUNT_EXCEEDED',
        path: `${pathPrefix}.gradient.stops`,
        message: `Stop 数が上限（${MAX_GRADIENT_STOPS} 件）を超えています（${rawGradient.stops.length} 件）。`,
        presetIndex: i,
        ...(idForContext === undefined ? {} : { presetId: idForContext }),
      });
    } else {
      const gradientValidation = validateGradient(rawGradient);
      if (!gradientValidation.valid) {
        for (const err of gradientValidation.errors) {
          issues.push({
            code: 'INVALID_GRADIENT',
            path: err.path ? `${pathPrefix}.gradient.${err.path}` : `${pathPrefix}.gradient`,
            message: err.message,
            presetIndex: i,
            ...(idForContext === undefined ? {} : { presetId: idForContext }),
            coreCode: err.code,
          });
        }
      } else if (gradientValidation.warnings.length > 0 && typeof rawId === 'string') {
        warningsByPresetId[rawId] = gradientValidation.warnings;
      }
    }

    if (issues.length === issueCountBefore) {
      presets.push({
        id: rawId as string,
        name: rawName as string,
        gradient: cloneGradient(rawGradient as Gradient),
        createdAt: rawItem.createdAt as string,
        updatedAt: rawItem.updatedAt as string,
        favorite: rawItem.favorite as boolean,
      });
    }
  }

  return { presets, warningsByPresetId };
}

export function validatePresetExport(raw: unknown): PresetExportParseResult {
  if (!isPlainObject(raw)) {
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INVALID_DOCUMENT',
          path: '',
          message: 'JSON のルートはオブジェクトである必要があります。',
        },
      ],
    };
  }

  if (raw.format !== PRESET_EXPORT_FORMAT) {
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INVALID_FORMAT',
          path: 'format',
          message: `format は "${PRESET_EXPORT_FORMAT}" である必要があります。`,
        },
      ],
    };
  }

  const version = raw.version;
  if (typeof version === 'number' && Number.isInteger(version) && version > PRESET_EXPORT_VERSION) {
    return {
      status: 'future-version',
      detectedVersion: version,
      issues: [
        {
          code: 'UNKNOWN_FUTURE_VERSION',
          path: 'version',
          message: `未対応の新しいスキーマバージョン（version: ${version}）です。このバージョンの Gradator 2 ではインポートできません。`,
        },
      ],
    };
  }

  const issues: PresetSchemaIssue[] = [];
  if (version !== PRESET_EXPORT_VERSION) {
    issues.push({
      code: 'INVALID_VERSION',
      path: 'version',
      message: `version は ${PRESET_EXPORT_VERSION} である必要があります。`,
    });
  }

  checkUnknownKeys(raw, EXPORT_ALLOWED_KEYS, '', issues);

  if (!isValidIsoTimestamp(raw.exportedAt)) {
    issues.push({
      code: 'INVALID_TIMESTAMP',
      path: 'exportedAt',
      message: 'exportedAt は有効な ISO 8601 日時文字列である必要があります。',
    });
  }

  const { presets, warningsByPresetId } = validateUserPresetArray(raw.presets, issues);

  if (issues.length > 0) {
    return { status: 'invalid', issues };
  }

  return {
    status: 'ok',
    document: {
      format: PRESET_EXPORT_FORMAT,
      version: PRESET_EXPORT_VERSION,
      exportedAt: raw.exportedAt as string,
      presets,
    },
    warningsByPresetId,
  };
}

export function parsePresetExportJson(rawText: string): PresetExportParseResult {
  if (typeof rawText !== 'string') {
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INVALID_JSON',
          path: '',
          message: 'JSON 文字列が指定されていません。',
        },
      ],
    };
  }

  const byteSize = getUtf8ByteLength(rawText);
  if (byteSize > MAX_PRESET_JSON_BYTES) {
    const oversizedFutureVersion = detectFutureVersionInOversizedText(
      rawText,
      PRESET_EXPORT_FORMAT,
      PRESET_EXPORT_VERSION,
    );
    if (oversizedFutureVersion !== null) {
      return {
        status: 'future-version',
        detectedVersion: oversizedFutureVersion,
        issues: [
          {
            code: 'UNKNOWN_FUTURE_VERSION',
            path: 'version',
            message: `未対応の新しいスキーマバージョン（version: ${oversizedFutureVersion}）です。このバージョンの Gradator 2 ではインポートできません。`,
          },
        ],
      };
    }
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INPUT_SIZE_EXCEEDED',
          path: '',
          message: `JSON ファイルサイズが上限（${MAX_PRESET_JSON_BYTES.toLocaleString()} bytes / 2 MiB）を超えています。`,
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (caught: unknown) {
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INVALID_JSON',
          path: '',
          message: `JSON の構文解析に失敗しました: ${caught instanceof Error ? caught.message : String(caught)}`,
        },
      ],
    };
  }

  return validatePresetExport(parsed);
}

export function validateStoredPresetDocument(raw: unknown): StoredPresetDocumentParseResult {
  if (!isPlainObject(raw)) {
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INVALID_DOCUMENT',
          path: '',
          message: '保存データのルートはオブジェクトである必要があります。',
        },
      ],
    };
  }

  if (raw.format !== PRESET_STORAGE_FORMAT) {
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INVALID_FORMAT',
          path: 'format',
          message: `保存データの format は "${PRESET_STORAGE_FORMAT}" である必要があります。`,
        },
      ],
    };
  }

  const version = raw.version;
  if (
    typeof version === 'number' &&
    Number.isInteger(version) &&
    version > PRESET_STORAGE_VERSION
  ) {
    return {
      status: 'future-version',
      detectedVersion: version,
      issues: [
        {
          code: 'UNKNOWN_FUTURE_VERSION',
          path: 'version',
          message: `未対応の新しい保存形式（version: ${version}）が検出されました。データ保護のため自動上書きを停止しています。`,
        },
      ],
    };
  }

  const issues: PresetSchemaIssue[] = [];
  if (version !== PRESET_STORAGE_VERSION) {
    issues.push({
      code: 'INVALID_VERSION',
      path: 'version',
      message: `保存データの version は ${PRESET_STORAGE_VERSION} である必要があります。`,
    });
  }

  checkUnknownKeys(raw, STORAGE_ALLOWED_KEYS, '', issues);

  if (typeof raw.revision !== 'number' || !Number.isSafeInteger(raw.revision) || raw.revision < 0) {
    issues.push({
      code: 'INVALID_REVISION',
      path: 'revision',
      message: 'revision は 0 以上の安全な整数である必要があります。',
    });
  }

  if (!isValidIsoTimestamp(raw.updatedAt)) {
    issues.push({
      code: 'INVALID_TIMESTAMP',
      path: 'updatedAt',
      message: 'updatedAt は有効な ISO 8601 日時文字列である必要があります。',
    });
  }

  const { presets, warningsByPresetId } = validateUserPresetArray(raw.presets, issues);

  if (issues.length > 0) {
    return { status: 'invalid', issues };
  }

  return {
    status: 'ok',
    document: {
      format: PRESET_STORAGE_FORMAT,
      version: PRESET_STORAGE_VERSION,
      revision: raw.revision as number,
      updatedAt: raw.updatedAt as string,
      presets,
    },
    warningsByPresetId,
  };
}

export function parseStoredPresetDocumentJson(rawText: string): StoredPresetDocumentParseResult {
  if (typeof rawText !== 'string') {
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INVALID_JSON',
          path: '',
          message: '保存データが存在しません。',
        },
      ],
    };
  }

  const byteSize = getUtf8ByteLength(rawText);
  if (byteSize > MAX_PRESET_JSON_BYTES) {
    const oversizedFutureVersion = detectFutureVersionInOversizedText(
      rawText,
      PRESET_STORAGE_FORMAT,
      PRESET_STORAGE_VERSION,
    );
    if (oversizedFutureVersion !== null) {
      return {
        status: 'future-version',
        detectedVersion: oversizedFutureVersion,
        issues: [
          {
            code: 'UNKNOWN_FUTURE_VERSION',
            path: 'version',
            message: `未対応の新しい保存形式（version: ${oversizedFutureVersion}）が検出されました。データ保護のため自動上書き・初期化を停止しています。`,
          },
        ],
      };
    }
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INPUT_SIZE_EXCEEDED',
          path: '',
          message: `保存データサイズが上限（2 MiB）を超えています。`,
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (caught: unknown) {
    return {
      status: 'invalid',
      issues: [
        {
          code: 'INVALID_JSON',
          path: '',
          message: `保存データの JSON 解析に失敗しました: ${caught instanceof Error ? caught.message : String(caught)}`,
        },
      ],
    };
  }

  return validateStoredPresetDocument(parsed);
}

/**
 * Validates a candidate user preset list prior to ANY save operation, enforcing
 * preset count, stop count, gradient validity, and round-trip JSON byte-size
 * compatibility for both exact formatted `PresetExport` and `StoredPresetDocument`.
 */
export function validateUserPresetsForSave(
  candidatePresets: readonly UserPreset[],
  nextRevision: number,
  updatedAt: string,
): PresetSaveValidationResult {
  const issues: PresetSchemaIssue[] = [];
  const { presets, warningsByPresetId } = validateUserPresetArray(candidatePresets, issues);
  if (issues.length > 0) {
    return { ok: false, issues };
  }

  // Verify exact formatted JSON export round-trip byte size limit (matches serializePresetExport)
  const sampleExport: PresetExport = {
    format: PRESET_EXPORT_FORMAT,
    version: PRESET_EXPORT_VERSION,
    exportedAt: '9999-12-31T23:59:59.999+00:00',
    presets,
  };
  const exportBytes = getUtf8ByteLength(formatPresetExportDocument(sampleExport));
  if (exportBytes > MAX_PRESET_JSON_BYTES) {
    return {
      ok: false,
      issues: [
        {
          code: 'INPUT_SIZE_EXCEEDED',
          path: 'presets',
          message: `保存後のエクスポート JSON サイズ（${exportBytes.toLocaleString()} bytes）が上限（2 MiB）を超過するため保存できません。`,
        },
      ],
    };
  }

  // Also verify StoredPresetDocument byte size limit
  const sampleStorage: StoredPresetDocument = {
    format: PRESET_STORAGE_FORMAT,
    version: PRESET_STORAGE_VERSION,
    revision: nextRevision,
    updatedAt,
    presets,
  };
  const storageBytes = getUtf8ByteLength(JSON.stringify(sampleStorage));
  if (storageBytes > MAX_PRESET_JSON_BYTES) {
    return {
      ok: false,
      issues: [
        {
          code: 'INPUT_SIZE_EXCEEDED',
          path: 'presets',
          message: `保存データサイズ（${storageBytes.toLocaleString()} bytes）が上限（2 MiB）を超過するため保存できません。`,
        },
      ],
    };
  }

  return {
    ok: true,
    presets,
    warningsByPresetId,
  };
}
