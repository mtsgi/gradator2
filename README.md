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

`@gradator/core`・`@gradator/css`（Serializer / Parser）および `apps/web` の `linear-gradient` / `radial-gradient` / `conic-gradient`（すべて `repeating-*` 対応）ビジュアルエディタ（Interactive Canvas・水平 Stop トラック・常設インスペクター・常設カラー編集パネル・リアルタイム CSS 出力・常設プリセットパネル / モバイル 5 タブ・JSON Import/Export・CSS インポート UI・レスポンシブ対応）と GitHub Pages 先行公開 CI/CD 基盤を実装済みです。公開ドキュメントサイト統合（`apps/docs`）は後続 Issue で対応予定です。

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
