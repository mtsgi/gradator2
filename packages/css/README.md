# Gradator CSS

`@gradator/core` の意味的な Gradient モデルと CSS 文字列を相互変換するパーサー / シリアライザーパッケージです。

## 特徴

- Pure TypeScript / ESM（`isolatedDeclarations` 準拠）
- runtime 依存は `@gradator/core` のみ（Vue / DOM API / 外部ランタイム依存なし）
- `@gradator/core` のドメインモデルを重複定義せずそのまま利用
- `vp pack`（tsdown）による ESM および型定義ファイル（`.d.mts`）出力

## CSS Serializer API

`Gradient` モデルから意味的に正しい CSS Gradient 文字列および CSS 宣言文字列を生成する純粋関数を提供します。入力モデルやオプションオブジェクトは一切破壊しません。

### 公開 API

- `serializeGradient(gradient, options?)`: 全 6 種の CSS Gradient 関数文字列（`linear-gradient()` / `radial-gradient()` / `conic-gradient()` / `repeating-linear-gradient()` / `repeating-radial-gradient()` / `repeating-conic-gradient()`）を生成します。
- `serializeDeclaration(gradient, options?)`: CSS 宣言文字列（既定: `background-image: <gradient>;`）を生成します。
- `formatGradientFunctionName(kind, repeating?)`: Gradient 種別と `repeating` フラグから CSS 関数名を生成します。
- 型ガード・定数:
  - `isGradientSerializeSuccess()` / `isGradientSerializeFailure()` / `isGradientSerializeOptionError()`
  - `CSS_COLOR_FORMATS`（`['modern', 'legacy']`）
  - `DEFAULT_SERIALIZE_PRECISION`（`null`）
  - `DEFAULT_DECLARATION_PROPERTY`（`'background-image'`）
  - `GRADIENT_SERIALIZE_OPTION_ERROR_CODE`（`'INVALID_SERIALIZE_OPTION'`）

### Result 型とバリデーション連携

`serializeGradient()` / `serializeDeclaration()` は例外を投げず、`GradientSerializeResult` を返します。

```ts
type GradientSerializeResult =
  | {
      readonly ok: true;
      readonly css: string;
      readonly warnings: readonly GradientValidationWarning[];
    }
  | {
      readonly ok: false;
      readonly errors: readonly GradientSerializeError[];
      readonly warnings: readonly GradientValidationWarning[];
    };
```

- **内部バリデーション**: 常に `@gradator/core` の `validateGradient()` を実行します。
  - `error` が 1 件以上ある場合は `{ ok: false, errors, warnings }` を返し、不正な CSS を生成しません。
  - `warning` のみの場合は `{ ok: true, css, warnings }` として CSS を生成し、警告を呼び出し側へ構造化して返却します。
- **オプション検証**: 不正なオプション（非オブジェクト、`colorFormat` の不正値、負・非整数・非安全な整数の `precision`、不正な `property` や `includeSemicolon`）も例外を投げず、`code: 'INVALID_SERIALIZE_OPTION'` のエラーとして `errors` に含めて返します（モデル検証エラーと同時発生した場合は両方を収集して返却）。
- **`normalizeGradient()` との責務分離**: Serializer 内部では `normalizeGradient()` を自動実行しません。角度の折り返し・色チャンネルのクランプ・stop 順序の並び替えを行わず、入力モデルの値・順序・単位をそのまま出力します。正規化した CSS を出力したい場合は、呼び出し側で事前に `normalizeGradient()` を実行してください。

### 出力仕様

#### ジオメトリと省略ルール

- モデル上で `undefined` のジオメトリのみ出力を省略します。明示指定されている値は CSS デフォルトと同値（`to bottom` / `180deg` / `ellipse` / `farthest-corner` / `from 0deg` / `at center center` 等）であってもそのまま出力します。
- **Linear**: `[ <angle> | to <side-or-corner> ]`（`direction` 省略時はプレリュードなし）
- **Radial**: `[ <shape> ] [ <size> ] [ at <position> ]` の順で出力します。`shape` を省略した単一 `<length>` 半径（暗黙の円）や 2 軸 `<length-percentage>` 半径（暗黙の楕円）、extent キーワードのみの指定もそのまま有効な CSS として出力します。
- **Conic**: `[ from <angle> ] [ at <position> ]` の順で出力します。

#### `GradientPosition` の CSS `<position>` 変換

- 両軸とも `edge-offset` を含まない場合（`value` / `keyword` のみ）は常に 2 値構文 `<x> <y>` を出力します（例: `center center`, `left 30%`, `25% 75%`）。
- 片軸でも `edge-offset` を含む場合は、CSS Values and Units Level 4 の `<position>` 構文制約（`background-position` と異なり 3 値構文や `edge-offset` と裸の `<length-percentage>` の混在が不可）に準拠し、必ず 4 値構文へ変換します:
  - X 軸: `edge-offset` → `${edge} ${offset}`、`value` → `left ${value}`、`keyword('left')` → `left 0%`、`keyword('center')` → `left 50%`、`keyword('right')` → `right 0%`
  - Y 軸: `edge-offset` → `${edge} ${offset}`、`value` → `top ${value}`、`keyword('top')` → `top 0%`、`keyword('center')` → `top 50%`、`keyword('bottom')` → `bottom 0%`

#### 色 (`sRGB` / `HSL` / `alpha`) の出力形式

`options.colorFormat` で切替可能です（既定: `'modern'`）。

- `'modern'`（CSS Color 4 スペース区切り構文）:
  - `srgb`: `rgb(255 87 34)` / `rgb(255 87 34 / 0.5)`
  - `hsl`: `hsl(260 80% 55%)` / `hsl(260 80% 55% / 0.5)`（hue は単位なし度数）
- `'legacy'`（カンマ区切り構文）:
  - `srgb`: `rgb(255, 87, 34)` / `rgba(255, 87, 34, 0.5)`
  - `hsl`: `hsl(260, 80%, 55%)` / `hsla(260, 80%, 55%, 0.5)`
- フォーマット後の `alpha` 文字列表記が `'1'` の場合、冗長な alpha 指定は省略します。

#### `ColorStop` / `ColorHint`

- 位置あり `ColorStop`: `<color> <position>`
- 位置省略 `ColorStop`: `<color>`
- `ColorHint`: `<position>`
- 各要素は `, ` で結合します。

#### 数値の文字列化と `precision`

- **既定値（`precision: null` — 丸めなし）**: デフォルトでは丸めを行わず、入力 `number` の元の精度をそのまま出力します。これにより、微小な stop 位置差の消失や、モデル検証時には存在しなかった繰り返し周期の退化（`repeating-*`）、`1` 未満の微小な `alpha` 差の消失を防ぎます。
- **明示的な丸め（`options.precision`）**: 非負の安全な整数（`Number.isSafeInteger(p) && p >= 0`）を明示指定した場合のみ、指定した小数桁数へ丸めて末尾の不要な `0` と小数点を除去します（実際の小数桁数以上の値が指定された場合は丸めをスキップします）。
  > **注意**: `precision` を明示指定した場合、微小な stop 位置差の消失・繰り返し周期の退化・`1` に近い `alpha` の不透明化（`1` への丸めによる alpha 省略）などにより、**CSS の意味や描画結果が変化する可能性があります**。
- **指数表記なし・`-0` 正規化・単位保持**: `1e-7` や `1e+21` などの指数表記は使用せず通常の 10 進小数文字列で出力します。`-0`（および丸め結果が `-0` になる値）は常に `0` として出力し、`0px` / `0deg` / `0%` など値が `0` でも単位は省略せず保持します。

#### `serializeDeclaration()` の仕様

- 既定出力: `background-image: <gradient>;`
- `options.property`（既定: `'background-image'`）: 標準 CSS プロパティ名・ベンダープレフィックス（`-webkit-mask-image` 等）・カスタムプロパティ（`--*`）を指定可能です。
  > **注意**: `property` の検証は安全な ASCII プロパティ名の部分集合（`/^(?:--[a-zA-Z0-9_-]+|-?[a-zA-Z][a-zA-Z0-9-]*)$/`）を対象としており、**そのプロパティが CSS 仕様上に実在することや `<gradient>` / `<image>` 値を受け入れることまでは保証しません**。
- `options.includeSemicolon`（既定: `true`）: `false` を指定すると末尾の `;` を省略します。
- `SerializeGradientOptions` の `colorFormat` / `precision` も同様に利用できます。

### 将来の CSS Parser との round-trip 互換性

Serializer は CSS 文字列の完全な lossless 再現（元の書式・空白・省略形の保持）ではなく、意味的に正しい CSS の生成を優先しています。将来の CSS Parser との連携においても**意味的な round-trip 互換性**を目標としており、明示的な `precision` による数値丸めや `edge-offset` を含む `GradientPosition` の 4 値構文変換によって、再パース後のモデルが元のモデルと構造的に完全一致することまでは保証しません。

### 利用例

```ts
import {
  angle,
  createColorHint,
  createColorStop,
  createLinearGradient,
  hsl,
  linearAngleDirection,
  normalizeGradient,
  percentage,
  srgb,
} from '@gradator/core';
import { isGradientSerializeSuccess, serializeDeclaration, serializeGradient } from '@gradator/css';

const gradient = normalizeGradient(
  createLinearGradient({
    id: 'hero',
    direction: linearAngleDirection(angle(135, 'deg')),
    stops: [
      createColorStop({ id: 's1', color: srgb(255, 87, 34), position: percentage(0) }),
      createColorHint({ id: 'h1', position: percentage(45) }),
      createColorStop({ id: 's2', color: hsl(260, 80, 55, 0.8), position: percentage(100) }),
    ],
  }),
);

const cssResult = serializeGradient(gradient);
if (isGradientSerializeSuccess(cssResult)) {
  // linear-gradient(135deg, rgb(255 87 34) 0%, 45%, hsl(260 80% 55% / 0.8) 100%)
  console.log(cssResult.css);
}

const declResult = serializeDeclaration(gradient, {
  property: 'background',
  colorFormat: 'legacy',
  precision: 2,
});
if (isGradientSerializeSuccess(declResult)) {
  // background: linear-gradient(135deg, rgb(255, 87, 34) 0%, 45%, hsla(260, 80%, 55%, 0.8) 100%);
  console.log(declResult.css);
}
```

## テストフィクスチャ

Serializer の回帰テストおよび将来の CSS Parser（Issue #12）で共有する代表テストフィクスチャを、テスト専用ディレクトリ `packages/css/test/fixtures/` に整備しています。

- **非公開・本番バンドル非混入**: `src/index.ts` や `package.json` の `exports` からは公開せず、ユニットテスト（`src/serialize-fixtures.test.ts`）および Playwright E2E テスト（`apps/web/e2e/css-serializer.spec.ts`）からのみ参照します。
- **対象ケース**: 全 6 種（`linear` / `radial` / `conic` × `repeating`）を網羅する 23 件のクリーンな代表ケース（`validateGradient()` で error 0・warning 0）。期待 CSS は Serializer の出力から自動生成せず独立定義しています。
- **責務分離**: 網羅マトリクス・数値境界値・警告/正規化連携・不正モデル・オプション固有の検証は `src/serialize.test.ts` に分離しています。
- **round-trip 区分**: 将来の Parser 向けに、ID を除いた構造一致を期待する `'structural-without-ids'` と、4 値 `<position>` 展開等により意味的等価性で検証する `'semantic-only'` を明示区別しています。
- **非対応構文**: 現行データモデル未対応の double-position color stop（`red 20% 40%`）や `in oklch`、`calc()` 等は対象外です。

詳細は [test/fixtures/README.md](./test/fixtures/README.md) を参照してください。

## CSS Parser API

CSS Gradient 文字列（関数単体および CSS 宣言）を `@gradator/core` の semantic model (`Gradient`) へ変換する Pure TypeScript の自前 Tokenizer / Parser を提供します。外部 CSS パーサーライブラリや DOM / CSSOM には依存せず、入力やオプションオブジェクトを破壊しません。

### 公開 API

- `parseGradient(source, options?)`: 全 6 種の CSS Gradient 関数文字列（`linear-gradient()` / `radial-gradient()` / `conic-gradient()` および各 `repeating-*`）を解析します。
- `parseDeclaration(source, options?)`: 単一の CSS 宣言文字列（例: `background-image: linear-gradient(...);` / `--hero: ... !important`）を解析し、`property`・`gradient`・`important` を返します。
- 型ガード・定数:
  - `isParseGradientSuccess()` / `isParseGradientFailure()`
  - `isParseDeclarationSuccess()` / `isParseDeclarationFailure()`
  - `isGradientParseError()` / `isGradientParseWarning()`
  - `PARSE_ID_KINDS`（`['gradient', 'stop', 'hint']`）
  - `GRADIENT_PARSE_ERROR_CODES`
  - `GRADIENT_PARSE_WARNING_CODES`（`['COLOR_CHANNEL_CLAMPED']`）

### Result 型と診断

`parseGradient()` / `parseDeclaration()` は例外を投げず、Serializer と対称な discriminated union Result を返します。

```ts
type ParseGradientResult =
  | {
      readonly ok: true;
      readonly gradient: Gradient;
      readonly warnings: readonly ParseWarning[];
    }
  | {
      readonly ok: false;
      readonly errors: readonly ParseError[];
      readonly warnings: readonly ParseWarning[];
    };

type ParseDeclarationResult =
  | {
      readonly ok: true;
      readonly property: string;
      readonly gradient: Gradient;
      readonly important: boolean;
      readonly warnings: readonly ParseWarning[];
    }
  | {
      readonly ok: false;
      readonly errors: readonly ParseError[];
      readonly warnings: readonly ParseWarning[];
    };
```

- **Parser 固有診断と原文位置 (`span`)**: Parser 固有のエラー・警告には原文の 0-based UTF-16 オフセット `span: { start, end }` を付与し、インポート UI 等から問題箇所を特定できます。
  - エラーコード: `INVALID_PARSE_INPUT` / `INVALID_PARSE_OPTION` / `INPUT_LIMIT_EXCEEDED` / `SYNTAX_ERROR` / `UNSUPPORTED_SYNTAX` / `INVALID_VALUE` / `INVALID_GENERATED_ID` / `DUPLICATE_GENERATED_ID` / `ID_GENERATION_FAILED`
  - 警告コード: `COLOR_CHANNEL_CLAMPED`
- **`validateGradient()` との連携**: 構文解析・モデル構築後に必ず `@gradator/core` の `validateGradient()` を実行します。Core 由来のエラーがある場合は成功モデルを返さず失敗とし、警告（`UNORDERED_STOPS` / `UNNORMALIZED_ANGLE` / `COLOR_HINT_OUT_OF_RANGE` / `DEGENERATE_REPEATING_INTERVAL` 等）は Parser 警告と合わせて保持して返却します。
- **`normalizeGradient()` との責務分離**: Parser 内部では `normalizeGradient()` を自動実行しません。元の数値・単位・Stop/Hint 順序・範囲外 Stop 位置・範囲外 Gradient 角度をそのまま保持します（色チャンネルの CSS Color 4 仕様準拠変換を除く）。

### 対応構文・変換方針・対象外

#### 対応構文

- **6 種の Gradient 関数**: `linear-gradient` / `radial-gradient` / `conic-gradient` と各 `repeating-*`（大文字小文字不問、CSS コメント・空白対応）。
- **ジオメトリと省略維持**:
  - `direction` / `shape` / `size` / `angle` / `position` / Stop `position` の省略はモデル上 `undefined` のまま維持します（shape 省略の単一 `<length>` や 2 軸半径でも暗黙の `shape` を補完しません）。
  - **Linear**: `<angle>`、`to <side-or-corner>`（`to right top` 等の水平先対角は Core モデル表現 `'top right'` へ意味等価に正規化）。
  - **Radial**: `circle` / `ellipse`、4 種 extent、単一 `<length>` 半径、2 軸 `<length-percentage>` 半径（`shape` と `size` は任意順）、`at <position>`。
  - **Conic**: `from <angle>`、`at <position>`。
- **中心位置 `<position>`（CSS Values Level 4）**: 1 値・2 値・4 値構文に対応します（1 値構文の省略軸は Core `GradientPosition` の必須軸へ等価な `center` キーワードで補完します）。`background-position` 固有の 3 値構文（例: `at right 20px center`）は `<position>` 仕様外のため `INVALID_VALUE` として拒否します。
- **単位なし `0` の等価変換**: CSS Images 4 / CSS Values 4 に従い、`<length>` 文脈（Linear/Radial の Stop・Hint・Radial 半径・`<position>` オフセット）の単位なし `0` は `length(0, 'px')`、`<angle>` 文脈（Linear 方向および Conic の `from` / Stop / Hint）の単位なし `0` は `angle(0, 'deg')` へ変換します。
- **色表記と CSS Color 4 チャンネル変換**:
  - HEX（3/4/6/8 桁）、CSS Color 4 全 148 名前付き色、`transparent` → `srgb` へ意味保持変換。
  - `rgb()` / `rgba()`・`hsl()` / `hsla()` の modern（スペース区切り・`/` alpha）および legacy（カンマ区切り）構文に対応。RGB 百分率は `(percent * 255) / 100` で 2 進小数誤差を回避し、HSL 色相は単位周期で先行折り返し後に度数換算して微小精度保持とオーバーフロー耐性を両立します。
  - CSS Color 4 仕様が定める parse-time クランプ（`rgb()`/`rgba()` の `r`/`g`/`b`、全色関数の `alpha`、`hsl()`/`hsla()` の負の Saturation `s < 0`）はクランプ後に `COLOR_CHANNEL_CLAMPED` warning を返します。
- **Color Stop / Hint / Double-position**:
  - Double-position Color Stop（例: `red 0% 40%`）は同色の独立した 2 つの `ColorStop`（順序維持・一意 ID）へ展開します。単一エントリの Double-position（例: `linear-gradient(red 0% 50%)`）も 2 Stop へ展開して検証します。
- **CSS 宣言 (`parseDeclaration()`)**:
  - 安全な ASCII プロパティ名・ベンダープレフィックス（ASCII 小文字へ正規化）およびカスタムプロパティ `--*`（大文字小文字を保持）と単一 Gradient 関数を受理します。末尾 `;` の有無および `!important`（`important: boolean`）に対応します（`!important` は `Gradient` モデルへ追加しません）。

#### 対象外（`UNSUPPORTED_SYNTAX` で中止）

- 現行 Core モデルで表現できない色空間・色関数・キーワード（`oklch()`, `oklab()`, `lab()`, `lch()`, `hwb()`, `color()`, `color-mix()`, `light-dark()`, `currentColor`, システムカラー, `none`, 相対色構文 `rgb(from ...)` 等）
- CSS Color 4 で parse-time クランプされない out-of-gamut HSL（`s > 100%` または `l < 0%` / `l > 100%`）— 意味を変える近似クランプを行わず `UNSUPPORTED_SYNTAX` とします
- 色補間空間・hue 補間（`in oklch`, `in hsl longer hue` 等）
- 単一位置または位置省略の単一 Color Stop（例: `linear-gradient(red)`, `linear-gradient(red 50%)` — CSS Images 4 では妥当だが現行 Core モデルの 2 Stop 制約により `UNSUPPORTED_SYNTAX`）
- CSS 関数評価（`var()`, `calc()`, `min()`, `max()`, `clamp()` 等）、未対応 CSS 長さ単位（`ch`, `dvh`, `cqw` 等）、ベンダープレフィックス付きグラデーション関数（`-webkit-linear-gradient()` 等）、CSS エスケープ表現
- 複数レイヤー（カンマ区切り複数画像）、複合 `background` 値、複数宣言・スタイルシート全体

### ID 生成 (`options.generateId`)

- 既定では決定論的 ID（`'gradient-1'`, `'stop-1'`, `'stop-2'`, ..., `'hint-1'`, ...）を割り当てます。
- `options.generateId` でカスタム生成関数 `(context: ParseIdContext) => string` を指定できます。例外送出（`ID_GENERATION_FAILED`）、空/空白/非文字列（`INVALID_GENERATED_ID`）、Stop/Hint 間重複（`DUPLICATE_GENERATED_ID`）はすべて構造化エラーとして安全に処理します。

### 意味的 round-trip の制約

Parser は原文の書式・コメント・HEX/名前付き色表記・Double-position 表記をそのまま復元する lossless parser ではなく、描画上の意味を維持する **semantic round-trip** を提供します。

- `parseGradient(css) -> serializeGradient(gradient)` では HEX/名前付き色・単位なし `0`・Double-position・1 値 `<position>`・対角逆順キーワード等が標準的な Core/Serializer 表現へ正規化されます。
- `parseGradient(css) -> serializeGradient(gradient) -> parseGradient(out)` は（既定 ID 生成を含めて）構造的に冪等です。
- `parseDeclaration()` の `important` メタデータは結果オブジェクト上で別途保持されます（`serializeDeclaration()` には破壊的変更を加えていません）。

### Parser 利用例

```ts
import {
  isParseDeclarationSuccess,
  isParseGradientSuccess,
  parseDeclaration,
  parseGradient,
  serializeGradient,
} from '@gradator/css';

const parsed = parseGradient(
  'linear-gradient(135deg, #ff5722 0% 30%, 50%, hsl(0.5turn 80% 55%) 100%)',
);
if (isParseGradientSuccess(parsed)) {
  const out = serializeGradient(parsed.gradient);
  if (out.ok) {
    // linear-gradient(135deg, rgb(255 87 34) 0%, rgb(255 87 34) 30%, 50%, hsl(180 80% 55%) 100%)
    console.log(out.css);
  }
}

const decl = parseDeclaration('--Hero-Bg: conic-gradient(from 0, red 0, blue 1turn) !important;');
if (isParseDeclarationSuccess(decl)) {
  console.log(decl.property); // '--Hero-Bg'
  console.log(decl.important); // true
}
```
