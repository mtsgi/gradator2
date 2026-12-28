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
│  ├─ docs/   # 公開ドキュメントサイト（Blume 2.x・日英対応）
│  └─ web/    # ビジュアルエディタ（Vue 3.5）
├─ docs/      # 内部開発資料（アーキテクチャ・運用ガイド等）
└─ packages/
   ├─ core/
   └─ css/
```

- `@gradator/core`: Gradientのデータモデルと編集操作（現在 `0.1.0` 開発版・npm 未公開）
- `@gradator/css`: CSS Gradientのパーサー / シリアライザー（現在 `0.1.0` 開発版・npm 未公開）
- `apps/web`: Gradator 2のビジュアルエディタ
- `apps/docs`: ライブラリ利用者・エディタ利用者向けの日英公開ドキュメントサイト（Blume + Vue Islands + TypeDoc 自動生成 API リファレンス + Playground）

## 技術スタック

- **Runtime / Package Manager**: Node.js 26 LTS / npm 12（npm Workspaces）
- **Toolchain**: Vite+ 1.x（Vite 8.x / Rolldown / tsdown / Vite Task）
- **Language**: TypeScript 7.0.x（`apps/docs` の TypeDoc 抽出用のみ `typescript@^6.0.3` をローカル隔離配置）
- **Web (`apps/web`)**: Vue 3.5（Composition API / `<script setup>`）、通常 Virtual DOM、`@vitejs/plugin-vue`、Reka UI 2.12.x（Stable プリミティブ・通常エントリーポイント）、素のCSS + CSS Custom Properties、`shallowRef` / `computed` / composable による状態管理
- **Docs (`apps/docs`)**: Blume 2.3.x（Astro 7 / Vite / Orama 日英検索 / AI 向け静的出力 `llms.txt`・`llms-full.txt`・ページ別 `.md`・静的 JSON API・OpenAPI 3.1）、`@astrojs/vue` による Vue Islands、TypeDoc 0.28.x による公開 API 自動生成
- **Libraries (`@gradator/core`, `@gradator/css`)**: Pure TypeScript、ESM、`vp pack`（tsdown）によるバンドルと型定義（`.d.mts`）出力
- **Test / Quality**: Vitest 5.x、Playwright、Oxlint、Oxfmt、`blume validate` / `blume audit`

## 開発コマンド

リポジトリルートから以下のコマンドを実行できます。

```bash
# 依存パッケージのインストール
npm ci

# Webアプリ開発サーバーの起動
npm run dev

# 公開ドキュメント（apps/docs）開発サーバーの起動
npm run dev:docs

# 全パッケージ・Webアプリ・Docsのビルド
npm run build

# 公開ドキュメント（apps/docs）の独立ビルド（既定サブパス: /gradator2/docs）
npm run build:docs

# 公開 API リファレンスの再生成 / 整合性検証（TypeDoc ↔ .d.mts）
npm run docs:api:generate
npm run docs:api:verify

# 公開ドキュメントの検証（API 整合・リンク検証・SEO/品質監査・AI 静的出力・サブパス検査）
npm run verify:docs

# 公開ドキュメントのサブパスローカルプレビュー（http://127.0.0.1:4175/gradator2/docs/）
npm run preview:docs

# 公開ドキュメントのビルド・静的検査・Playwright E2E の一括実行
npm run test:docs

# フォーマット・Lint・型チェックの一括実行
npm run check

# Lintの実行
npm run lint

# フォーマットチェック / フォーマット適用
npm run fmt:check
npm run fmt

# Unit Testの実行（Vitest：core / css / web / docs 共有サンプル・Playground ロジック）
npm test

# E2E Testの実行（Playwright：apps/web）
npm run test:e2e

# GitHub Pages 向け統合ビルド（/gradator2/ 想定で Editor + Docs + 404 + build-info + root llms.txt を dist-pages/ へステージング）
npm run build:pages

# GitHub Pages 統合成果物の静的監査＋実ブラウザ E2E 検証（Editor / Docs 全38ページ / AI 成果物 / 404 / build-info）
npm run test:pages

# GitHub Pages 統合成果物のローカルプレビュー（Editor: http://127.0.0.1:4174/gradator2/ / Docs: /gradator2/docs/）
npm run preview:pages
```

## 公開・デプロイ（GitHub Pages 統合構成）

Gradator 2 はビジュアルエディタ（`apps/web`）と公開ドキュメントサイト（`apps/docs`）を **単一の静的成果物（`dist-pages/`）** として GitHub Pages へ統合デプロイします。

- **公開 URL**:
  - **Editor**: https://mtsgi.github.io/gradator2/
  - **Docs（日本語 / English）**: https://mtsgi.github.io/gradator2/docs/ （英語: `/docs/en/`）
  - **ビルド情報 / ルート案内 `llms.txt`**: `/gradator2/build-info.json`・`/gradator2/llms.txt`（AI 向け正本はすべて `/gradator2/docs/` 配下に集約）
- **単一検証済み artifact のデプロイ**: [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) で `npm run check` / `npm test` / `npm run build` / `npm run verify:docs` / `npm run test:e2e` / 独立 Docs E2E / ルート `/` 互換検証 / `npm run build:pages`（Core・CSS を 1 回のみビルドして共有）/ `npm run test:pages` を通過した **同一の `dist-pages/` artifact** を、再ビルドせず `actions/upload-pages-artifact@v5`（`include-hidden-files: true`）→ `actions/deploy-pages@v5` で公開します。PR や検証失敗時は公開せず既存の公開サイトを維持します。
- **永続 Auto / Pinned モードと手動デプロイ**:
  - `master` 上の [`.github/pages-publish.json`](./.github/pages-publish.json) で `auto`（`master` 更新時に自動公開）と `pinned`（指定コミット SHA 固定・`master` 更新時は通常 CI のみ継続）を永続管理します。
  - `workflow_dispatch`（`master` 限定）で信頼済み `master` 履歴に属するコミット SHA / タグを指定してフル検証・公開できます。全デプロイ経路および旧ワークフロー互換の `concurrency`（`group: pages`, `cancel-in-progress: false`, `queue: max`）と公開直前ゲート（実 artifact ID・`build-info.json` SHA-256・厳格 `VERIFIED_DIRTY`・最新 `origin/master` 照合）を適用し、公開後は本番 URL に対する軽量 HTTP スモークテスト（SHA・ダイジェスト・公開モード照合／上限付きリトライ・自動ロールバックなし）を実行します。
- **対応する過去バージョンの範囲**: Issue #20 の統合契約マーカー（[`scripts/lib/pages-contract.json`](./scripts/lib/pages-contract.json) v1）を持つ **#20 導入以降の `master` コミット** のみを対象とします。#20 導入前の旧版や `master` 履歴外の ref は、Editor のみ誤公開や別コミット混在を防ぐため明示エラーで拒否します。

URL 環境変数（`GRADATOR_SITE_ORIGIN` / `GRADATOR_BASE_PATH`・独自ドメイン移行対応）、Auto / Pinned 操作手順、手動ロールバック・TOCTOU 制約と復旧手順、公開後チェックリストの詳細は [`docs/deployment.md`](./docs/deployment.md) を参照してください。

## 開発状況

`@gradator/core`・`@gradator/css`（Serializer / Parser）・`apps/web`（`linear-gradient` / `radial-gradient` / `conic-gradient` および `repeating-*` ビジュアルエディタ・プリセット管理・JSON Import/Export・CSS インポート UI・Docs/ヘルプ導線・ビルド情報表示）・`apps/docs`（Blume ベースの日英公開ドキュメント・TypeDoc API Reference・Playground・AI 向け静的出力）および GitHub Pages 統合デプロイ基盤（#20）を実装済みです。npm パッケージ公開準備（#21）は後続 Issue で対応予定です。

### プリセット管理・JSON Import/Export・CSS インポート

- **内蔵プリセット & ユーザープリセット**: 全 6 種類（`linear` / `radial` / `conic` × `repeating`）を網羅する読み取り専用の内蔵プリセット（7 件）と、新規保存・明示的上書き・別名保存・複製・名前変更・削除・お気に入り・名前検索・種別フィルター・お気に入り絞り込み・更新日時ソートに対応したユーザープリセットを Desktop 常設サイドパネルおよび Mobile `Presets` タブで管理できます。
- **未保存変更の保護**: 編集中の Gradient モデルと保存基準スナップショットの差分から「変更あり」を検出し、プリセット読込や CSS の直接編集前には「保存して読み込む」「変更を破棄して読み込む」「キャンセル」を確認します。編集中プリセットの削除や他タブ更新でもキャンバス内容は自動置換しません。
- **JSON Export / Import（v1 スキーマ）**: 個別・全件とも共通の `format: "gradator-presets"` / `version: 1` 配列形式でメタデータと Gradient semantic model をエクスポートします。インポート時はサイズ（2 MiB）・件数（500 件）・Stop 数（256 件）・重複 ID・未知バージョン・`@gradator/core` `validateGradient()` を厳格検証し、不正ファイルは全体拒否、完全一致は自動スキップ、ID 競合は「別 ID で追加」「既存を上書き」「スキップ」を明示選択して一括保存します。
- **`localStorage` 永続化・1 世代バックアップ・競合対策**: 主キー `gradator2.presets` と 1 世代バックアップ `gradator2.presets.backup` にバージョン付きドキュメントを保存します。主データ破損や主キー欠損＋バックアップ残存時は自動上書きせず明示復元・破損原文ダウンロードを提供し、主キー・バックアップ双方の未知将来バージョンを保護します。`navigator.locks`（Web Locks API）対応環境では書込を直列化し、非対応環境では直前再読込＋`revision` / 原文スナップショット比較＋`storage` イベント同期へフォールバックします（`localStorage` 2 キー間の書込および Web Locks 非対応環境での同時書込に対する完全なハードウェア原子性は保証されません）。
- **CSS インポート UI**: `@gradator/css` の `parseGradient()` / `parseDeclaration()` を利用して単一 Gradient 関数・単一 CSS 宣言を解析し、プレビュー・位置付きエラー・警告を表示したうえで「プリセットに保存」または「エディタで開く」を選択できます。複数レイヤー・`var()`・`calc()`・`oklch()` / 色補間空間・ルールセット `{ ... }` 等は未対応構文として明示拒否します。宣言の `property` および `!important` は確認表示のみ行い、Gradient モデル・プリセット保存・エディタ CSS 出力には保持しません。

![Gradator 2 プリセット管理（デスクトップ）](./docs/images/presets-desktop.png)

![Gradator 2 CSS インポートダイアログ（デスクトップ）](./docs/images/css-import-dialog-desktop.png)

![Gradator 2 プリセットタブ（モバイル）](./docs/images/presets-mobile.png)

![Gradator 2 radial-gradient エディタ（デスクトップ）](./docs/images/radial-editor-desktop.png)

![Gradator 2 conic-gradient エディタ（デスクトップ）](./docs/images/conic-editor-desktop.png)
