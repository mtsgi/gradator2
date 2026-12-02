# アーキテクチャ

Gradator 2は、再利用可能かつフレームワーク非依存なTypeScriptパッケージを中心に構成するCSSグラデーションのビジュアルエディタです。

## リポジトリ構成

```text
gradator2/
├─ apps/
│  └─ web/
├─ packages/
│  ├─ core/
│  └─ css/
└─ docs/
```

## 各パッケージの責務

### `packages/core`

Gradientの意味的なデータモデルと編集操作を担当します。

Vue、ブラウザDOM API、CSS文字列の解析には依存しません。

主な責務:

- Gradientのデータモデル
- linear / radial / conic の各Gradient型
- repeating gradient
- color stop / color hint
- position / angle
- immutableな編集操作
- 正規化とバリデーション
- undo / redoに利用できる基礎機能

### `packages/css`

CSS文字列と`core`の内部モデルの相互変換を担当します。

想定する公開API:

```ts
parseGradient(source);
serializeGradient(gradient);
parseBackground(source);
serializeDeclaration(gradient);
```

初期実装では、元のCSS表記を完全に保持するlossless parserではなく、ビジュアルエディタで扱いやすい意味的なモデルへの変換を優先します。

### `apps/web`

Gradator 2のビジュアルエディタです。

GradientのルールをVueコンポーネント側へ重複実装せず、`core`と`css`の公開APIを利用します。

UI基盤の構成と設計方針:

- **Reka UI の採用方針（Stable プリミティブ限定）**: `reka-ui` 2.12.x（通常 VDOM エントリーポイント）の **Stable プリミティブ**（`ConfigProvider` / `Slider` / `NumberField` / `Select` / `Switch` / `Popover` / `Dialog`）を `apps/web/src/components/ui/` の薄いラッパー群で利用します。Reka UI 2.12 時点で Alpha ステータスである Color 系プリミティブ（`ColorArea` / `ColorSlider` / `ColorField` / `ColorSwatch`）は採用を見送り、Stable プリミティブと独自 2D HSV カラーエリア（`UiColorArea2d`）を組み合わせて `UiColorPicker` を構成します（将来の Stable 昇格・メジャー更新時の再評価は許容）。Stop 編集トラックなど Gradient 固有の操作系も必要に応じて独自コンポーネントとします。
- **CSS Custom Properties によるデザイントークン**: `apps/web/src/styles/tokens.css` と `base.css` にサーフェス階層・境界線・テキスト・アクセント・フォーカスリング・状態色・余白・角丸・`z-index`・タッチターゲット最小サイズ（`44px`）・`prefers-reduced-motion` 対応をセマンティックトークンとして集約します。
- **色モデル変換アダプタ（`apps/web/src/lib/color-adapter.ts`）**:
  - `@gradator/core` の `Color`（`srgb` / `hsl`）と UI 編集表現（2D HSV・HEX・表示用 CSS 文字列）の相互変換を担当します。
  - 原則として RGB / HSL / HSV チャンネルの整数丸めは行わずモデルの数値精度を保持し、整数丸めは HEX 出力や UI 表示境界のみに限定します。
  - 編集対象 stop の `Color.space`（`srgb` / `hsl`）を書き戻し時も保持し、色空間の変更は明示的な UI 操作のみで行います。
  - Alpha のみの変更は HSV 等への色空間変換を行わず元の色空間と各色チャンネルをそのまま維持します。未変更の HEX 入力での Enter / blur や数値フィールドの未編集 blur でも不要な量子化や更新を発生させません。
  - HSL モデルでは無彩色（`s = 0` や `l = 0 / 100`）でもモデルに明示された `h` を尊重し、sRGB の無彩色では編集セッション中の Hue を、黒色（`v = 0`）付近では HSV 編集セッション中の Saturation を保持します。別 Stop への切替や外部からのモデル更新時はセッション状態を明示同期します。
  - `h` の `[0, 360)` 周期正規化とチャンネルクランプにより、色編集に起因する不正値や色チャンネル警告を発生させないことを保証します（Gradient 全体の順序警告や repeating 間隔警告等の有無は `validateGradient()` の責務です）。
- **`shallowRef` による immutable 状態管理と `live` / `commit` 境界（`apps/web/src/composables/useGradientState.ts`）**:
  - `shallowRef<Gradient>` を単一の真実源とし、公開時はディープ Proxy 化を避ける `computed` 経由で生の immutable スナップショットを返します。`validation` / `serialization` / `declaration` / `functionName` 等の派生状態も `computed` で導出します。
  - `applyOperation()` では Gradient 全体の暗黙正規化を行わず、正規化は編集対象フィールド（角度・色チャンネル・`-0` 等）に限定することで、編集対象外の Stop やジオメトリの値・オブジェクト参照を保持します。
  - ドラッグ中の連続更新（`live`）と確定操作（`commit`）を分離し、将来の Undo / Redo 履歴管理へ接続できる薄い `onCommit` フックを備えます。各操作セッション（ジェスチャ ID）は `operationKey` と単調増加する `transactionId` に対応付けて `live` 更新・`commit`・`cancel` のすべてへ伝播し、別操作・古い操作からの遅延 `live` 更新や `commit` / `cancel` が現在のトランザクションを再開・確定・取消しないようにします。確定時は参照比較だけでなく構造的な値等価（`isSameGradient()`）を判定し、開始時と同値へ戻った操作は no-op として不要な commit を発火しません。
  - `pointerup` は 1 回だけ確定、`pointercancel` は開始前スナップショットへ取消復元、`lostpointercapture` は未終了ドラッグのみ 1 回確定、Popover 閉鎖・アンマウント・別操作開始時は保留中操作を自動確定するライフサイクルを徹底し、二重発火・次操作への状態持ち越し・マルチタッチでのアクティブポインター上書きを防ぎます。
- **アクセシビリティ・キーボード・タッチ・モバイル幅**:
  - 2D HSV エリアは 2D ポインター/タッチ操作・2D キーボード操作に加え、彩度・明度それぞれを独立して操作できるネイティブ `<input type="range">` を併設し、ARIA 属性・`disabled` 状態・`:focus-visible` フォーカスリングを確保します。
  - モバイル幅（375px）では 1 カラムレイアウト、Popover の衝突回避とビューポート内収まり、`touch-action: none`、十分なタップ領域（44px）を確保します。

## データフロー

```text
UI
 ↓
Gradient Model
 ↓
normalize / validate
 ↓
CSS Serializer
```

CSSを読み込む場合:

```text
CSS Source
 ↓
CSS Parser
 ↓
Gradient Model
 ↓
Visual Editor
```

## 初期Gradientモデル

```ts
type GradientKind = 'linear' | 'radial' | 'conic';

type Gradient = LinearGradient | RadialGradient | ConicGradient;

interface GradientBase<TStop extends GradientStop = GradientStop> {
  readonly id: string;
  readonly repeating: boolean;
  readonly stops: readonly TStop[];
}

interface LinearGradient extends GradientBase<LinearGradientStop> {
  readonly kind: 'linear';
  readonly direction?: LinearDirection;
}

type RadialGradient = CircleRadialGradient | EllipseRadialGradient | UnspecifiedShapeRadialGradient;

interface ConicGradient extends GradientBase<ConicGradientStop> {
  readonly kind: 'conic';
  readonly angle?: Angle;
  readonly position?: GradientPosition;
}
```

- repeating gradientは6種類の独立した型として扱わず、linear / radial / conicの3種類に対する `repeating: boolean` として表現します。
- `GradientStop<TPosition>` は `ColorStop<TPosition> | ColorHint<TPosition>` の discriminated union とし、linear / radial では `LengthPercentage`、conic では `AnglePercentage` に型レベルで制限します。
- `Color` は `space` による discriminated union とし、初期段階では `srgb` と `hsl` を定義します。
- CSS構文の省略を表現できるよう、`direction` / `shape` / `size` / `position` / `angle` などのジオメトリ系プロパティはオプショナルとしています。
- 現時点の初期データモデルでは、double-position color stop（`red 20% 40%`）、色補間空間（`in oklch` 等）、`srgb` / `hsl` 以外の高度な CSS Color 表現（`oklch`, `color-mix()`, `var(--...)` 等）、CSS 数学関数（`calc()` 等）、複数グラデーションレイヤー合成は対象外としています。

## Gradient 編集操作 API

`@gradator/core` の編集操作は、以下の7つの純粋関数として提供します。

- Stop 操作: `addStop()`, `removeStop()`, `updateStop()`, `moveStop()`, `duplicateStop()`
- Gradient 操作: `setRepeating()`, `setGradientKind()`

設計方針:

- **統一 Result 型**: 例外を投げず、`GradientOperationResult<TGradient>`（`{ ok: true, gradient } | { ok: false, error }`）で構造化されたエラーコード（`STOP_NOT_FOUND` / `DUPLICATE_STOP_ID` / `INVALID_STOP_ID` / `INVALID_STOP_INDEX` / `INVALID_STOP_PATCH` / `INCOMPATIBLE_STOP_POSITION` / `INVALID_GEOMETRY`）を返します。
- **非破壊性と構造共有**: 入力モデルや `stops` 配列を破壊せず、変更対象外の stop やジオメトリのオブジェクト参照を共有します。正当な操作で構造化データの値に変化がない場合は入力と同一参照（`===`）を返します（CSS の意味的等価性や単位正規化は no-op 判定の対象外です）。
- **決定論的 ID 管理と Undo / Redo 拡張性**: stop の複製でも新しい `id` の明示指定を必須とすることで決定論性を維持し、`result.ok && result.gradient !== current` による変更検出と合わせて将来のスナップショット方式・コマンド方式の Undo / Redo へ拡張しやすくしています。
- **種別変更時の単位とジオメトリ**: `radial` ↔ `conic` 間のみ `position` を引き継ぎます。非互換な stop 位置単位（`Length` ↔ `Angle`）はデフォルトでエラーとし、オプションで `'drop'` または `'convert-angle'`（`linear` / `radial` 向けのみ、1 周 = `100%` の相対位置への換算であり見た目の完全な維持は保証しません）を明示選択できます。
- **正規化・バリデーションとの責務分離**: 編集操作 API では操作上の構造的不変条件（ID 重複・インデックス範囲・パッチの妥当性・種別と位置単位/形状とサイズの整合性）のみを検証し、必須 stop 数・数値範囲・stop 順序や角度の正規化は正規化・バリデーション API に委ねます。

## Gradient 正規化・バリデーション API

`@gradator/core` の正規化・バリデーションは以下の純粋関数として提供します。

- `normalizeGradient(gradient, options?)`: `Gradient` 本体を非破壊かつ冪等に正規化して返します（no-op 時は入力と同一参照 `===` を返却）。
- `validateGradient(gradient: unknown)`: `unknown` 入力（将来の JSON インポートやパーサー出力を含む）に対し例外を投げず、`{ valid, issues, errors, warnings }` を返します。
- `isValidGradient(gradient: unknown): boolean`: `validateGradient(gradient).valid` を返す真偽値ヘルパーです（構造上 `Gradient` 型を満たす入力でもバリデーションに失敗し得るため、型ガードではなく `boolean` を返します）。

設計方針:

- **CSS 意味保持と編集用ソートの分離**: CSS の Color Stop Fixup は配列を並べ替えず先行最大位置へ引き上げるため、`normalizeGradient()` の `sortStops` は既定値 `false` とします。`{ sortStops: true }` を明示した場合のみ編集目的の安定ソートを行い、省略 position・比較不能単位を跨がず、`ColorHint` の構文制約および元の隣接 `ColorStop` ペアを壊す並べ替えは実行しません（なお `sortStops: true` は CSS 描画意味の完全保持を保証しません）。
- **単位・精度保持と初期モデル前提**: 角度正規化は元の `AngleUnit` を保持したまま `[0, 1周)` へ折り返し（`conic` の stop position は折り返さない）、すでに正規範囲内にある微小値の精度を損ないません。色チャンネルのクランプ（`srgb` / `hsl`）や必須 `ColorStop` 数（2 件以上）は Gradator 初期データモデルの対応範囲に基づく仕様です。
- **事前診断と error / warning 分離**: 正規化前の診断結果（`UNNORMALIZED_ANGLE` / `COLOR_CHANNEL_OUT_OF_RANGE` / `UNORDERED_STOPS` 等）が必要な場合は `normalizeGradient()` より前に `validateGradient()` を呼び出します。`NaN` / `±Infinity`・負の radial 半径・不正構造などの正規化不能値は `normalizeGradient()` で変更せず残し、`validateGradient()` で確実に `error` として検出します。`DEGENERATE_REPEATING_INTERVAL` は先頭・末尾の省略位置補完および中間 `ColorStop` / `ColorHint` を含む CSS Fixup を考慮し、静的に確定できる場合のみ `warning` を返します。

## CSS Gradient Serializer API

`@gradator/css` の Serializer は、`@gradator/core` のモデル型と `validateGradient()` を再利用する純粋・非破壊関数として提供します（Vue / DOM / 外部ランタイム依存なし）。

- `serializeGradient(gradient, options?)`: 全 6 種（`linear` / `radial` / `conic` × `repeating`）の CSS Gradient 関数文字列を生成します。
- `serializeDeclaration(gradient, options?)`: CSS 宣言文字列（既定: `background-image: <gradient>;`）を生成します。

設計方針:

- **例外非送出の統一 Result 型とバリデーション連携**: 常に `validateGradient()` を実行し、`{ ok: true, css, warnings } | { ok: false, errors, warnings }` を返します。`error` がある場合は失敗、`warning` のみの場合は `warnings` を保持したまま生成を続行します。不正なオプションも `INVALID_SERIALIZE_OPTION` として `errors` へ構造化します。
- **`normalizeGradient()` との責務分離**: Serializer 内部では正規化を行わず、入力モデルの角度・色・stop 順序・位置・単位を暗黙変更しません。正規化は呼び出し側が事前に `normalizeGradient()` を実行するパイプラインで制御します。
- **CSS 仕様準拠の出力とデフォルト精度保持**:
  - 色は CSS Color 4 モダン構文（`rgb(r g b / a)` / `hsl(h s% l% / a)`）を既定とし、`colorFormat: 'legacy'` でカンマ構文（`rgba` / `hsla`）も選択できます。
  - ジオメトリはモデル上で `undefined` の項目のみ省略し、明示された値は CSS デフォルトと同値でも出力します。`GradientPosition` で片軸でも `edge-offset` を含む場合は CSS Values 4 `<position>` 準拠の 4 値構文へ変換します。
  - 数値は既定で丸めを行わず（`precision: null`）、微小な stop 位置差・繰り返し周期・`alpha` の精度を保持します（指数表記なし、`-0` は `0`、単位は常に保持）。`precision`（非負の安全な整数）を明示指定した場合のみ丸めを行い、CSS の意味や描画結果が変化し得ることを明示仕様とします。
  - `serializeDeclaration()` の `property` 検証は安全な ASCII プロパティ名・カスタムプロパティ（`--*`）の部分集合を対象とし、プロパティの実在や `<gradient>` 値との適合性までは保証しません。
- **意味的な round-trip 互換性**: 完全な lossless 再現ではなく意味的に正しい CSS 生成を優先し、将来の CSS Parser との意味的 round-trip 互換性を目標とします（明示的な `precision` 丸めや 4 値 `<position>` 変換による元のモデルとの構造的完全一致は保証しません）。
- **共通テストフィクスチャ（テスト専用・非公開）**: Serializer 回帰テスト・Playwright の `CSS.supports` テスト・将来の CSS Parser テストで再利用する代表ケース（全 6 種・error 0 / warning 0 のクリーンモデルと独立定義の期待 CSS）を `packages/css/test/fixtures/` に分離して管理します。各フィクスチャでは Serializer 固有の追加期待値（`legacy` 色形式・宣言出力）と共有基準 CSS（`canonicalCss`）を分離し、将来の Parser 向けに ID 除外の構造一致（`structural-without-ids`）と意味的 round-trip（`semantic-only`）を明示区別します（詳細は [`packages/css/test/fixtures/README.md`](../packages/css/test/fixtures/README.md) を参照）。

## 設計原則

1. コアロジックはフレームワーク非依存にする。
2. 生成済みCSS文字列ではなく、意味的なGradientモデルをアプリケーション状態として保持する。
3. CSSはモデルから生成する。
4. 編集操作は可能な限りimmutableにする。
5. CSSのimport / exportに必要な単位情報を保持する。
6. CSS Colorの高度な機能はMVPへ固定的に組み込まず、後から拡張可能な設計にする。

## 技術スタックと依存関係

### 採用技術

- **Runtime / パッケージ管理**: Node.js 26 LTS、npm 12（npm Workspaces: `apps/*`, `packages/*`）
  - workspace間の内部依存には `workspace:*` を使用せず、通常のsemver（`^0.1.0` など）を使用する
- **Toolchain**: Vite+ 1.x（Vite 8.x、Vitest 5.x、Oxlint、Oxfmt、tsdown、Vite Task）
- **TypeScript**: TypeScript 7.0.x
- **Web (`apps/web`)**:
  - Vue 3.5 stable（Composition API / `<script setup>`）、通常 Virtual DOM、`@vitejs/plugin-vue`（Vapor / Vize は不採用）
  - Reka UI 2.12.x（Stable プリミティブ・通常エントリーポイント。Alpha 段階の Color 系プリミティブは見送り）
  - 素のCSS + CSS Custom Properties によるデザイントークン（Tailwind CSS / UnoCSS は使用しない）
  - `shallowRef` / `computed` と composable を中心とした immutable スナップショット状態管理（Pinia / Nuxt は使用しない）
  - 永続化は `localStorage` を利用し、backendを持たないstatic web applicationとして動作させる
- **Libraries (`@gradator/core`, `@gradator/css`)**:
  - Pure TypeScript、ESM出力 + TypeScript declaration出力（`vp pack` / tsdown）
  - VueおよびブラウザDOM APIに依存しない
  - `@gradator/core` はruntime dependency 0を維持する
  - `@gradator/css` のruntime dependencyは `@gradator/core` のみとする
- **テスト / 品質管理**:
  - Unit Test: Vitest 5.x
  - E2E Test: Playwright
  - Lint / Type Check: Oxlint
  - Format: Oxfmt

### パッケージ間の依存方向

```text
@gradator/core
      ↑
@gradator/css

@gradator/core ─┐
                ├─ apps/web
@gradator/css ──┘
```

`@gradator/core` が `@gradator/css` や Vue に依存する逆方向の依存は作成しません。
