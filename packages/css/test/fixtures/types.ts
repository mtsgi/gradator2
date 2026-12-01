import type { ConicGradient, Gradient, LinearGradient, RadialGradient } from '@gradator/core';

/**
 * 将来の CSS Gradient Parser で `canonicalCss` を再パースした際の round-trip 期待区分。
 *
 * - `'structural-without-ids'`: CSS 文字列に含まれない `gradient.id` / `stop.id` を除き、
 *   元モデルと構造的に一致するモデルへ復元できることを期待するケース。
 * - `'semantic-only'`: シリアライズ時の仕様準拠変換（例: 片軸 `edge-offset` に伴う
 *   CSS Values 4 の 4 値 `<position>` 展開）により元モデルとは構造が変化し得るため、
 *   CSS としての意味的等価性（semantic round-trip）で検証すべきケース。
 */
export const PARSER_ROUND_TRIP_MODES = ['structural-without-ids', 'semantic-only'] as const;

export type ParserRoundTripMode = (typeof PARSER_ROUND_TRIP_MODES)[number];

/**
 * Serializer 固有の追加期待値。
 *
 * 既定の `serializeGradient(gradient)` 出力は将来の Parser の基準入力と共有するため
 * ルートの `canonicalCss` に定義し、ここには Serializer 固有のオプションや宣言 API の
 * 独立した期待値のみを分離します。
 */
export interface GradientFixtureSerializerExpectations {
  /** `serializeGradient(gradient, { colorFormat: 'legacy' })` の独立定義した期待 CSS */
  readonly legacyCss?: string;
  /** `serializeDeclaration(gradient)`（既定オプション）の独立定義した期待 CSS 宣言 */
  readonly declarationCss?: string;
}

/** ID を除いた構造的一致を期待する Parser round-trip 定義 */
export interface StructuralParserRoundTripExpectation {
  readonly roundTrip: 'structural-without-ids';
  /** 構造一致判定における前提や補足（任意・日本語） */
  readonly roundTripNote?: string;
}

/** 意味的等価性による round-trip 検証を期待する Parser round-trip 定義 */
export interface SemanticParserRoundTripExpectation {
  readonly roundTrip: 'semantic-only';
  /** 構造差が生じる理由（必須・日本語） */
  readonly roundTripNote: string;
}

/**
 * 将来の CSS Gradient Parser（Issue #12）で再利用するための round-trip メタ情報。
 */
export type GradientFixtureParserExpectations =
  | StructuralParserRoundTripExpectation
  | SemanticParserRoundTripExpectation;

/**
 * Serializer の回帰テストおよび将来の Parser テストで共有する Gradient テストフィクスチャ。
 *
 * - `gradient` は `validateGradient()` で error 0 件・warning 0 件となるクリーンな代表モデルに限定します。
 * - `canonicalCss` および `serializer.*` の期待 CSS は Serializer 自身の実行結果から生成せず、
 *   独立した期待値として静的に定義します。
 */
export interface GradientFixture<TGradient extends Gradient = Gradient> {
  /** 全フィクスチャ間で一意なケース ID（kebab-case） */
  readonly id: string;
  /** ケースの検証意図・確認観点を説明する日本語ラベル */
  readonly description: string;
  /** 基準となる Gradient モデル */
  readonly gradient: TGradient;
  /**
   * Serializer の既定出力（CSS Color 4 modern 構文・`precision: null`）であり、
   * 将来の Parser の基準入力としても共有する独立定義の期待 CSS。
   */
  readonly canonicalCss: string;
  /** Serializer 固有の追加期待値（必要な代表ケースのみ定義） */
  readonly serializer?: GradientFixtureSerializerExpectations;
  /** 将来の Parser / round-trip 検証向けの期待区分と補足 */
  readonly parser: GradientFixtureParserExpectations;
}

export type LinearGradientFixture = GradientFixture<LinearGradient>;
export type RadialGradientFixture = GradientFixture<RadialGradient>;
export type ConicGradientFixture = GradientFixture<ConicGradient>;
