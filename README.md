# Gradator 2

CSSグラデーションを視覚的に作成・編集できるエディタ兼TypeScriptツールキットです。

Gradator 2は、初代 [Gradator](https://github.com/mtsgi/gradator) の後継プロジェクトです。CSSグラデーションの作成・編集・解析・シリアライズを、再利用可能なライブラリを中心とした構成で実装します。

![Gradator 2 linear-gradient エディタ（デスクトップ）](./docs/images/linear-editor-desktop.png)

## 目標

- linear / radial / conic gradient に対応する
- repeating gradient に対応する
- 直感的に操作できるビジュアルエディタを提供する
- Gradientのデータモデルと編集ロジックをフレームワーク非依存にする
- CSSグラデーションを編集可能な内部モデルへ変換する
- 内部モデルからCSSを生成する
- Webアプリ以外からも再利用できるコアライブラリを提供する

## 構成

```text
gradator2/
├─ apps/
│  └─ web/
└─ packages/
   ├─ core/
   └─ css/
```

- `@gradator/core`: Gradientのデータモデルと編集操作
- `@gradator/css`: CSS Gradientのパーサー / シリアライザー
- `apps/web`: Gradator 2のビジュアルエディタ

## 技術スタック

- **Runtime / Package Manager**: Node.js 26 LTS / npm 12（npm Workspaces）
- **Toolchain**: Vite+ 1.x（Vite 8.x / Rolldown / tsdown / Vite Task）
- **Language**: TypeScript 7.0.x
- **Web (`apps/web`)**: Vue 3.5（Composition API / `<script setup>`）、通常 Virtual DOM、`@vitejs/plugin-vue`、Reka UI 2.12.x（Stable プリミティブ・通常エントリーポイント）、素のCSS + CSS Custom Properties、`shallowRef` / `computed` / composable による状態管理
- **Libraries (`@gradator/core`, `@gradator/css`)**: Pure TypeScript、ESM、`vp pack`（tsdown）によるバンドルと型定義（`.d.mts`）出力
- **Test / Quality**: Vitest 5.x、Playwright、Oxlint、Oxfmt

## 開発コマンド

リポジトリルートから以下のコマンドを実行できます。

```bash
# 依存パッケージのインストール
npm ci

# Webアプリ開発サーバーの起動
npm run dev

# 全パッケージとWebアプリのビルド
npm run build

# フォーマット・Lint・型チェックの一括実行
npm run check

# Lintの実行
npm run lint

# フォーマットチェック / フォーマット適用
npm run fmt:check
npm run fmt

# Unit Testの実行（Vitest）
npm test

# E2E Testの実行（Playwright）
npm run test:e2e

# GitHub Pages 向けビルド（/gradator2/ 想定で dist-pages/ へステージング）
npm run build:pages

# GitHub Pages 向け成果物の静的検査＋サブパス実ブラウザ E2E 検証
npm run test:pages

# GitHub Pages 向け成果物のローカルプレビュー（http://127.0.0.1:4174/gradator2/）
npm run preview:pages
```

## 公開・デプロイ（GitHub Pages）

`apps/web`（Linear / Radial / Conic Interactive Editor）は GitHub Pages で公開する構成を備えています。

- **公開先 URL**: https://mtsgi.github.io/gradator2/ （初回公開後に利用可能）
- **デプロイ方式**: [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) 上で `master` ブランチの全 CI 検証（format / lint / type-check / unit test / build / Playwright E2E / `/gradator2/` 本番サブパス検証）が成功した場合のみ、同一コミットのビルド成果物（`dist-pages/`）を公式 GitHub Pages Actions（`configure-pages` / `upload-pages-artifact` / `deploy-pages`）で自動公開します。PR や CI 失敗時はデプロイされません。
- **将来の拡張**: Issue #19 / #20 で導入予定のライブラリ利用者向けドキュメント（`apps/docs`）は、`dist-pages/docs/` へ配置して `/gradator2/docs/` として単一 artifact に統合できる構成になっています。

GitHub Pages の初期設定（`Settings > Pages > Source: GitHub Actions`）、初回公開手順、公開後の確認チェックリスト、失敗時の再実行・復旧方法、および将来の独自ドメイン移行手順の詳細は [`docs/deployment.md`](./docs/deployment.md) を参照してください。

## 開発状況

`@gradator/core`・`@gradator/css`（Serializer / Parser）および `apps/web` の `linear-gradient` / `radial-gradient` / `conic-gradient`（すべて `repeating-*` 対応）ビジュアルエディタ（Interactive Canvas・水平 Stop トラック・常設インスペクター・常設カラー編集パネル・リアルタイム CSS 出力・レスポンシブ対応）と GitHub Pages 先行公開 CI/CD 基盤を実装済みです。Web エディタの CSS インポート UI、プリセット管理、公開ドキュメントサイト統合は後続 Issue で対応予定です。

![Gradator 2 radial-gradient エディタ（デスクトップ）](./docs/images/radial-editor-desktop.png)

![Gradator 2 conic-gradient エディタ（デスクトップ）](./docs/images/conic-editor-desktop.png)
