# CSS Gradient 共通テストフィクスチャ

`@gradator/css` の CSS Gradient Serializer 回帰テストおよび将来の CSS Gradient Parser（Issue #12）で再利用するテスト専用フィクスチャ集です。

## 位置づけと非公開方針

- **テスト専用モジュール**: 本ディレクトリは本番コード（`packages/css/src/`）から物理分離されており、`packages/css/src/index.ts` および `packages/css/package.json` の `exports` からは一切公開しません。
- **本番バンドルへの非混入**: `vp pack` のエントリポイントは `src/index.ts` のみであり、`packages/css/dist/` には出力されません。
- **利用箇所**:
  - ユニットテスト（Vitest）: `packages/css/src/serialize-fixtures.test.ts`（フィクスチャ整合性検証および Serializer 回帰テスト）
  - E2E テスト（Playwright）: `apps/web/e2e/css-serializer.spec.ts`（実ブラウザ Chromium の `CSS.supports('background-image', css)` 検証）
  - 将来の Parser テスト（Issue #12 予定）: `canonicalCss` からのパースおよび round-trip 検証

## ディレクトリ構成

```text
packages/css/test/fixtures/
├─ types.ts    # GradientFixture 型定義・ParserRoundTripMode 定数
├─ linear.ts   # linear-gradient / repeating-linear-gradient（8件）
├─ radial.ts   # radial-gradient / repeating-radial-gradient（9件）
├─ conic.ts    # conic-gradient / repeating-conic-gradient（6件）
├─ index.ts    # 全フィクスチャ集約（GRADIENT_FIXTURES: 23件）
└─ README.md   # 本ドキュメント
```

## データスキーマと期待値の分離方針

各フィクスチャは `GradientFixture<TGradient>`（`types.ts`）として以下の構造で管理します。

```ts
interface GradientFixture<TGradient extends Gradient = Gradient> {
  readonly id: string; // 一意なケース ID（kebab-case）
  readonly description: string; // ケースの検証意図を表す日本語の説明
  readonly gradient: TGradient; // 基準となる Gradient モデル（error 0 / warning 0）
  readonly canonicalCss: string; // Serializer 既定出力かつ Parser 基準入力（独立定義）
  readonly serializer?: {
    readonly legacyCss?: string; // colorFormat: 'legacy' 時の期待 CSS
    readonly declarationCss?: string; // serializeDeclaration() 既定時の期待宣言
  };
  readonly parser:
    | { readonly roundTrip: 'structural-without-ids'; readonly roundTripNote?: string }
    | { readonly roundTrip: 'semantic-only'; readonly roundTripNote: string };
}
```

### 1. 期待 CSS の独立定義ルール

`canonicalCss` および `serializer.legacyCss` / `serializer.declarationCss` は、**Serializer 自身の実行結果から自動生成せず、CSS 仕様に基づく独立した静的文字列リテラルとして記述**します。Serializer の回帰を確実に検知するため、テストコード側で動的に組み立てることも禁止します。

### 2. Serializer 固有期待値と Parser 共有期待値の分離

- **共有部分（`gradient` / `canonicalCss`）**:
  - `canonicalCss` は既定オプション（CSS Color 4 modern 構文・`precision: null`）における Serializer の期待出力であると同時に、将来の Parser が最初に読み込むべき基準 CSS 入力として共有します。
- **Serializer 固有部分（`serializer`）**:
  - `colorFormat: 'legacy'` の出力（`legacyCss`）や `serializeDeclaration()` の出力（`declarationCss`）など、Serializer 固有オプション・API の期待値を分離して管理します（なお、将来の Parser で `legacy` 色構文の受容テストに `legacyCss` を補助入力として参照すること自体は妨げません）。

### 3. 将来の Parser における「構造一致（ID 除外）」と「意味的 round-trip」の区別

CSS Gradient 文字列には内部モデルの `gradient.id` / `stop.id` が含まれないため、再パース結果で ID まで一致することはありません。さらに、CSS 仕様準拠のシリアライズ変換により元モデルとの構造差が生じるケースがあるため、`parser.roundTrip` で期待区分を明示します。

| 区分                       | 意味                                                                                                                                      | 対象となるケース                                                                                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `'structural-without-ids'` | `gradient.id` / `stop.id` を除き、元モデルと構造的に一致するモデルへの復元を期待                                                          | ジオメトリ・2 値 `<position>`・両軸 `edge-offset`・stop 構成が 1 対 1 で対応するケース                                                                                                                       |
| `'semantic-only'`          | CSS としての意味的等価性（semantic round-trip）で検証し、元モデルとの構造完全一致は要求しない（`roundTripNote` の記述を型レベルで必須化） | 片軸のみ `edge-offset` を持ち、もう片軸の `keyword` や `value` が CSS Values 4 の 4 値 `<position>` 構文（例: `verticalKeyword('center')` → `top 50%`、`positionValue(25%)` → `left 25%`）へ展開されるケース |

> **補足（shape 省略の radial 半径）**: `radial-implicit-circle-length`（`radial-gradient(60px, ...)`）は、モデル上の `UnspecifiedShapeRadialGradient`（`shape: undefined`）として復元される前提で `'structural-without-ids'` としています。将来の Parser（Issue #12）で暗黙の `shape: 'circle'` を補完する設計を採る場合は、`roundTripNote` の記載に従い意味的等価比較として扱います。

## 既存ユニットテストとの責務分離

| テスト対象                     | 配置場所                                                                                                              | 責務                                                                                                                                                                                                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **共通代表フィクスチャ**       | `packages/css/test/fixtures/` + `packages/css/src/serialize-fixtures.test.ts` + `apps/web/e2e/css-serializer.spec.ts` | `validateGradient()` が **error 0 件・warning 0 件**となるクリーンな代表ケース（全 6 種）の回帰検証、実ブラウザ `CSS.supports` 検証、および将来の Parser との共有データ基盤                                                                                                                   |
| **網羅・境界値・異常系テスト** | `packages/css/src/serialize.test.ts`                                                                                  | 全 8 方向・全 extent×shape・4 値 `<position>` 全 9 組合せのマトリクス網羅、数値境界値（`-0` / 指数表記回避 / `precision` 丸め）、警告付きモデルと `normalizeGradient()` の責務分離、不正モデル・破損入力、不正オプション、`Object.freeze` 不変性、`serializeDeclaration()` のプロパティ名検証 |

## フィクスチャ一覧（全 23 件）

### Linear / Repeating-Linear（`linear.ts`・8 件）

| ID                                       | 種別               | 検証観点                                                       | 追加 Serializer 期待値        | Parser `roundTrip`       |
| ---------------------------------------- | ------------------ | -------------------------------------------------------------- | ----------------------------- | ------------------------ |
| `linear-basic-two-stops`                 | `linear`           | 2 色単純・方向省略・位置省略・sRGB 不透明                      | `declarationCss`              | `structural-without-ids` |
| `linear-explicit-default-to-bottom`      | `linear`           | CSS 既定値と同値の `to bottom` 非省略・明示 `%` 位置           | —                             | `structural-without-ids` |
| `linear-angle-deg-multi-stop-hint`       | `linear`           | `135deg`・複数 stop・`ColorHint`・sRGB/HSL 半透明              | `legacyCss`, `declarationCss` | `structural-without-ids` |
| `linear-corner-mixed-length-units`       | `linear`           | 対角 `to top right`・`px`/`rem`/`em`/`vw`・省略位置混在        | —                             | `structural-without-ids` |
| `linear-angle-turn-transparent-hsl`      | `linear`           | `0.25turn`・HSL の不透明（alpha 省略）と完全透過（`alpha: 0`） | `legacyCss`                   | `structural-without-ids` |
| `linear-negative-and-overflow-positions` | `linear`           | `1.5rad`・負位置（`-10%`）・100% 超（`120%`）・`ColorHint`     | —                             | `structural-without-ids` |
| `repeating-linear-angle-stripes`         | `repeating-linear` | `45deg`・ハードストップ（同一位置隣接）・`px` 固定幅周期       | —                             | `structural-without-ids` |
| `repeating-linear-corner-hint-legacy`    | `repeating-linear` | `to bottom right`・`ColorHint`・`%`/`px` 混在・半透明          | `legacyCss`                   | `structural-without-ids` |

### Radial / Repeating-Radial（`radial.ts`・9 件）

| ID                                          | 種別               | 検証観点                                                                                                             | 追加 Serializer 期待値 | Parser `roundTrip`                   |
| ------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------ |
| `radial-omitted-geometry`                   | `radial`           | shape / size / position 全省略の 2 色                                                                                | —                      | `structural-without-ids`             |
| `radial-explicit-defaults`                  | `radial`           | 明示デフォルト `ellipse farthest-corner at center center` の非省略                                                   | `declarationCss`       | `structural-without-ids`             |
| `radial-circle-extent-position-hint`        | `radial`           | 明示 `circle`・`closest-side`・2 値数値 position・複数 stop・`ColorHint`                                             | —                      | `structural-without-ids`             |
| `radial-circle-explicit-length`             | `radial`           | 明示 `circle`・単一 `<length>` 半径（`60px`）・`left top`・半透明                                                    | `legacyCss`            | `structural-without-ids`             |
| `radial-implicit-circle-length`             | `radial`           | shape 省略の単一 `<length>` 半径（暗黙の円 `60px`）・`alpha: 0`                                                      | —                      | `structural-without-ids`（注記あり） |
| `radial-implicit-ellipse-radii-edge-offset` | `radial`           | shape 省略 2 軸 radii（`80px 40%`）・片軸 `edge-offset` + `keyword('center')` の 4 値 `<position>` 展開・`ColorHint` | —                      | `semantic-only`                      |
| `radial-extent-value-edge-offset`           | `radial`           | shape 省略・`closest-side`・`positionValue(25%)` + `verticalEdgeOffset('bottom', 12px)` の 4 値 `<position>` 展開    | —                      | `semantic-only`                      |
| `repeating-radial-circle-both-edge-offsets` | `repeating-radial` | 明示 `circle farthest-corner`・両軸 `edge-offset`・周期 stop                                                         | —                      | `structural-without-ids`             |
| `repeating-radial-ellipse-radii-units`      | `repeating-radial` | 明示 `ellipse`・2 軸 radii（`50% 30px`）・`vw`/`vh` position・`rem` 周期 + `ColorHint`                               | —                      | `structural-without-ids`             |

### Conic / Repeating-Conic（`conic.ts`・6 件）

| ID                                          | 種別              | 検証観点                                                                                                 | 追加 Serializer 期待値 | Parser `roundTrip`       |
| ------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------ |
| `conic-omitted-geometry-basic`              | `conic`           | `from` / `at` 省略・`deg`/`%`/`turn` 混在の 3 色                                                         | —                      | `structural-without-ids` |
| `conic-explicit-defaults`                   | `conic`           | 明示デフォルト `from 0deg at center center` の非省略                                                     | `declarationCss`       | `structural-without-ids` |
| `conic-from-turn-edge-offset-hint`          | `conic`           | `from 0.25turn`・片軸 `edge-offset` + `keyword('bottom')` の 4 値 `<position>` 展開・`ColorHint`・半透明 | `legacyCss`            | `semantic-only`          |
| `conic-position-only-multi-stop`            | `conic`           | `from` 省略・`at 25% 75%` のみ・4 色複数 stop                                                            | —                      | `structural-without-ids` |
| `repeating-conic-deg-grad-rad-legacy`       | `repeating-conic` | `from 45deg at center center`・`grad`/`rad` stop・半透明                                                 | `legacyCss`            | `structural-without-ids` |
| `repeating-conic-omitted-prelude-turn-hint` | `repeating-conic` | ジオメトリ省略・`turn` 単位・`ColorHint`・周期 stop                                                      | —                      | `structural-without-ids` |

## 現時点で対象外としている CSS 構文

`@gradator/core` の初期データモデルが未対応の以下の構文は、本フィクスチャの対象外としています（将来のモデル拡張 Issue で必要に応じて追加します）。

- **double-position color stop**（例: `red 20% 40%`）
- **色補間空間・hue 補間方式**（例: `in oklch longer hue`）
- **`srgb` / `hsl` 以外の高度な CSS Color 表現**（`oklch()`, `oklab()`, `lab()`, `lch()`, `color(display-p3 ...)`, `color-mix()`, `currentColor`, `var(--...)`、名前付き色や 16 進表記の保持等）
- **CSS 数学関数**（`calc()`, `min()`, `max()`, `clamp()` 等）
- **カンマ区切りによる複数グラデーションレイヤー合成**
- **単一 color stop のみのグラデーション**（現行バリデーション仕様では 2 件以上の `ColorStop` を必須とするため）
