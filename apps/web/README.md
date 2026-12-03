# Gradator 2 Web

Gradator 2のビジュアルエディタです。Dark Studio / Graphite を基調としたワークスペース型レイアウトと Interactive Canvas により、`linear-gradient` / `repeating-linear-gradient` を視覚的かつ精密に編集できます。

## スクリーンショット

![デスクトップ既定画面（1:1 / 135deg）](../../docs/images/linear-editor-desktop.png)

![デスクトップ 16:9 / 30deg / Repeating 有効時](../../docs/images/linear-editor-repeating-16-9.png)

| モバイル（375px / Gradient タブ）                                              | モバイル（375px / Stops タブ）                                           | モバイル（375px / 色タブ）                                           |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| ![モバイル Gradient タブ](../../docs/images/linear-editor-mobile-gradient.png) | ![モバイル Stops タブ](../../docs/images/linear-editor-mobile-stops.png) | ![モバイル 色タブ](../../docs/images/linear-editor-mobile-color.png) |

## 技術スタック

- Vue 3.5（Composition API / `<script setup>`）、通常 Virtual DOM、`@vitejs/plugin-vue`
- Reka UI 2.12.x（Stable プリミティブ・通常エントリーポイント）
- Lucide Icons（`@lucide/vue` 1.x、必要なアイコンのみ named import）
- TypeScript 7.0.x / Vite+（Vite 8.x）
- 素のCSS + CSS Custom Properties（Dark Studio / Graphite デザイントークン）
- `shallowRef` / `computed` / composable を中心とした immutable 状態管理

Gradientのモデル操作・正規化・バリデーション・CSS シリアライズは Web アプリ側へ重複実装せず、`@gradator/core` と `@gradator/css` の公開 API を利用します。プレビューと水平 Stop トラックの描画には Serializer が生成した実際の CSS をそのまま適用し、SVG は編集ガイド・ハンドルのオーバーレイのみに使用します。

## 主な機能（`linear-gradient` MVP）

- **Interactive Canvas**: CSS Images 仕様準拠の方向線（$u = (\sin\theta, -\cos\theta)$、$L = |W\sin\theta| + |H\cos\theta|$）・終点外側オフセットの円形角度ハンドル・色付き四角形 Stop ハンドル・方向線上のクリックによる Stop 追加・プレビュー比率切替（既定 `1:1`、`4:3` / `16:9` / `9:16`）・ガイド表示切替
- **水平 Stop トラック & Stop 一覧**: 実 CSS（`repeating` 反映）の水平トラック、空白クリックおよび `+ 追加` ボタン（選択/直前 Stop 色コピー）、交差時の位置＋配列順アトミック更新、同一位置ハードストップの保持・複製・順序入替（`↑` / `↓`）、最低 2 色ガード、Repeating 基準周期ハイライト
- **常設インスペクター & カラー編集**: CSS 角度規約準拠の角度ダイヤル・45° 8 方向ショートカット・小数保持数値入力・Repeating 切替、`UiColorEditorPanel` による常設 2D HSV / Hue / Alpha / HEX / sRGB・HSL 明示切替
- **リアルタイム CSS 出力**: `CSS宣言`（既定: `background-image: ...;`） / `関数のみ` 切替、Serializer 同一文字列のプレーン等幅表示・コピー、Clipboard 不可時のテキスト自動選択フォールバック、`error` / `warning` 診断表示
- **レスポンシブ & アクセシビリティ**: `1100px`（2 ペイン）/ `640px`（縦型＋設定 2 列）/ `640px` 未満（上部 Canvas＋トラック、下部 4 タブ `Gradient` / `Stops` / `色` / `CSS`）、`Shift` スナップ（角度 `15°` / 位置 `5%`）、キーボード操作、44px タップ領域

## ディレクトリ構成

- `src/styles/`: Dark Studio / Graphite デザイントークン（`tokens.css`）およびベーススタイル（`base.css`）
- `src/lib/`:
  - `color-adapter.ts`: `@gradator/core` の `srgb` / `hsl` 色モデルと UI 表現（HSV / HEX）の変換アダプタ
  - `linear-geometry.ts`: CSS 仕様準拠の `linear-gradient` 方向線・射影・矩形内外クリップ・全 360° 収まり計算
  - `stop-helpers.ts`: Stop 交差インデックス算出・コピー追加計画・削除後選択・同一位置入替判定・Repeating 周期導出
- `src/composables/`:
  - `useGradientState.ts`: `shallowRef<Gradient>` を中心とした immutable 状態管理と `live` / `commit` / `cancel` 境界
  - `useGestureTransactions.ts`: `gestureId` と `transactionId` の対応付けと中断済み遅延イベントの確実な遮断
- `src/components/ui/`: Reka UI Stable ラッパー群と `UiColorArea2d` / `UiColorEditorPanel` / `UiColorPicker`
- `src/components/editor/`: 製品エディタ固有コンポーネント群（`EditorHeader` / `EditorToolbar` / `GradientCanvas` / `LinearCanvasGuide` / `StopTrack` / `AngleDial` / `GradientInspector` / `StopList` / `CssOutputPanel`）
- `src/harness/`: 開発環境限定（`import.meta.env.DEV` 動的インポート・本番バンドル除外）の `#18` UI 基盤単体回帰ハーネス（`?harness=ui-foundation`）
