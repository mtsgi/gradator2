# Gradator 2 Web

Gradator 2のビジュアルエディタです。

## 技術スタック

- Vue 3.5（Composition API / `<script setup>`）、通常 Virtual DOM、`@vitejs/plugin-vue`
- Reka UI 2.12.x（Stable プリミティブ・通常エントリーポイント）
- TypeScript 7.0.x / Vite+（Vite 8.x）
- 素のCSS + CSS Custom Properties（デザイントークン）
- `shallowRef` / `computed` / composable を中心とした状態管理

Gradientのモデル操作・正規化・バリデーション・CSS シリアライズは Web アプリ側へ重複実装せず、`@gradator/core` と `@gradator/css` の公開 API を利用します。

## ディレクトリ構成

- `src/styles/`: CSS Custom Properties デザイントークン（`tokens.css`）およびベーススタイル（`base.css`）
- `src/lib/`: `@gradator/core` の `srgb` / `hsl` 色モデルと UI 表現（HSV / HEX）の変換アダプタ（`color-adapter.ts`）
- `src/composables/`: `shallowRef<Gradient>` を中心とした状態管理（`useGradientState.ts`）
- `src/components/ui/`: Reka UI Stable プリミティブの薄い共通ラッパー群と独自 2D HSV カラーエリア（`UiColorArea2d` / `UiColorPicker`）
