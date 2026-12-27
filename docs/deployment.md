# GitHub Pages 統合デプロイ・運用ガイド

Gradator 2 のビジュアルエディタ（`apps/web`）と公開ドキュメントサイト（`apps/docs`）を **単一の静的成果物（`dist-pages/`）** として統合ビルド・検証・公開するための構成、URL 設定、Auto / Pinned 運用手順、手動デプロイ・復旧手順、および公開後確認手順をまとめます。

---

## 公開構成と URL

| 対象                                   | 現行公開 URL（プロジェクトサイト）                     | 将来の独自ドメイン移行時（`GRADATOR_BASE_PATH=""`） |
| -------------------------------------- | ------------------------------------------------------ | --------------------------------------------------- |
| **Visual Editor (`apps/web`)**         | `https://mtsgi.github.io/gradator2/`                   | `https://<domain>/`                                 |
| **Public Docs (`apps/docs`, 日本語)**  | `https://mtsgi.github.io/gradator2/docs/`              | `https://<domain>/docs/`                            |
| **Public Docs (`apps/docs`, English)** | `https://mtsgi.github.io/gradator2/docs/en/`           | `https://<domain>/docs/en/`                         |
| **Build Metadata (`build-info.json`)** | `https://mtsgi.github.io/gradator2/build-info.json`    | `https://<domain>/build-info.json`                  |
| **Project Root AI Guide (`llms.txt`)** | `https://mtsgi.github.io/gradator2/llms.txt`           | `https://<domain>/llms.txt`                         |
| **Docs AI Corpus（正本）**             | `https://mtsgi.github.io/gradator2/docs/llms.txt` ほか | `https://<domain>/docs/llms.txt` ほか               |

### 統合成果物（`dist-pages/`）レイアウト

```text
dist-pages/
├── index.html                  # Editor エントリ（apps/web）
├── 404.html                    # 日英併記 Gradator 2 共通カスタム 404（HTTP 404 維持・自動リダイレクトなし）
├── build-info.json             # 公開対象の完全コミット SHA・dirty フラグ・ビルド日時・パッケージ版・公開モード
├── llms.txt                    # プロジェクトルート案内用（概要・開発版表記・Editor/Docs・正本 AI リンクのみ）
├── favicon.svg
├── assets/                     # Editor JS / CSS バンドル
└── docs/                       # Blume 静的成果物一式（正本・隠しディレクトリ含む）
    ├── index.html
    ├── en/
    ├── getting-started/
    ├── editor-guide/
    ├── concepts/
    ├── guides/
    ├── examples/
    ├── playground/
    ├── api-reference/
    ├── compatibility/
    ├── llms.txt                # Docs 正本
    ├── llms-full.txt           # Docs 正本（ルートへ複製しない）
    ├── index.md / en.md / **/*.md
    ├── api/docs/pages.json     # 静的 JSON API（ルートへ複製しない）
    ├── api/docs/navigation.json
    ├── openapi.json            # OpenAPI 3.1（ルートへ複製しない）
    ├── agent-readability.json
    ├── skill.md
    ├── blume-search.json
    ├── sitemap.xml / robots.txt
    └── .well-known/            # actions/upload-pages-artifact@v5 の include-hidden-files: true で保持
        ├── agent-skills/index.json
        ├── api-catalog
        ├── ai-catalog.json
        └── ard.json
```

### AI 向け静的配信と GitHub Pages の制約

- Blume が生成する AI 向け静的成果物（`llms.txt` / `llms-full.txt` / 各ページ `.md` / 静的 JSON API / `openapi.json` / `agent-readability.json` / `skill.md` / `.well-known/*`）は **すべて `docs/` 配下を正本** として維持します。
- プロジェクトルートには概要・開発版表記・Editor/Docs/正本 AI 成果物へのリンクのみを記載した案内用 `llms.txt` を自動生成し、全文や JSON API はルートへ複製しません。
- `actions/upload-pages-artifact@v5` は既定で隠しファイル（`.well-known/` 等）を除外するため、ワークフローでは **`include-hidden-files: true`** を明示指定して `.well-known/*` を保持します（`.git` / `.github` はアクション側で引き続き強制除外されます）。
- GitHub Pages の制約として、プロジェクトサイトでは `.well-known/*` はドメイン直下（`/.well-known/`）ではなく `/gradator2/docs/.well-known/` に配置され、HTTP Content Negotiation（`Accept: text/markdown`）やサーバー必須機能（ホスト型 MCP サーバー・Ask AI 等）は提供しません。

---

## 共通 URL 設定と環境変数互換性

URL 導出ロジックは [`scripts/lib/site-config.ts`](../scripts/lib/site-config.ts) に一元化しています。

| 環境変数                 | 用途・既定値                                                               | 備考                                                                                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GRADATOR_SITE_ORIGIN`   | 公開 Origin（既定: `https://mtsgi.github.io`）                             | `http:` / `https:` のみ許可。パス・クエリ・空文字は明示エラー                                                                                                          |
| `GRADATOR_BASE_PATH`     | Editor ベースパス（Pages 既定: `/gradator2/`、ローカル Web 開発既定: `/`） | `""`（空文字）は独自ドメインのルート `"/"` として正規化（`configure-pages` の `base_path` 出力と整合）                                                                 |
| `GRADATOR_DOCS_SITE`     | 独立 Docs コマンド互換用 Origin                                            | `GRADATOR_SITE_ORIGIN` と同時指定して値が矛盾する場合は明示エラー                                                                                                      |
| `GRADATOR_DOCS_BASE`     | 独立 Docs コマンド互換用ベースパス（既定: `${basePath}docs/`）             | `GRADATOR_BASE_PATH` から導出される `${basePath}docs/` と矛盾する場合は明示エラー                                                                                      |
| `VITE_GRADATOR_DOCS_URL` | ローカル `npm run dev` 時の Editor → Docs 遷移先上書き                     | 未指定時は公開 Docs URL（`https://mtsgi.github.io/gradator2/docs/`）へフォールバック。本番ビルド（`import.meta.env.PROD`）は常に同一オリジン `${basePath}docs/` を使用 |

---

## CI/CD アーキテクチャ（単一 artifact 再利用）

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) は、検証済み単一 artifact の再利用と最小権限を両立する 3 ジョブ構成です。

| Job                                                         | 実行条件                                                                                                     | 付与権限（最小権限）                                | 主な処理                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan` (`Resolve Target & Policy`)                          | 全トリガー（`pull_request` / `push` / `workflow_dispatch`）                                                  | `contents: read`, `pages: read`                     | `master` でのみ `actions/configure-pages@v6` から実 `origin`・`base_path` を取得。[`scripts/ci/resolve-deploy-plan.ts`](../scripts/ci/resolve-deploy-plan.ts) で `.github/pages-publish.json` 検証、ref 解決（SHA / タグのみ）、`master` 履歴到達確認、#20 互換確認を実行                                                                                                                                                                                                                                                                                                                       |
| `ci` (`Validate, Build & Stage Pages Artifact`)             | `needs: plan`                                                                                                | `contents: read`                                    | 解決済み `target_sha` をチェックアウト → `npm ci`（npm キャッシュ活用）→ `npm run check` → `npm test` → `npm run build` → `npm run verify:docs` → `npm run test:e2e` → 独立 Docs E2E → ルート `/` 互換ビルド＋代表 E2E → **本番設定で最終統合 `dist-pages/` をビルド（Core/CSS は 1 回のみビルドして Editor/Docs で共有）** → `npm run test:pages` → 出所記録（[`scripts/ci/record-artifact-meta.ts`](../scripts/ci/record-artifact-meta.ts)）→ 公開可能実行のみ **検証済み同一 `dist-pages/` を再ビルドせず `actions/upload-pages-artifact@v5`（`include-hidden-files: true`）でアップロード** |
| `deploy-pages` (`Deploy Verified Artifact to GitHub Pages`) | `needs: [plan, ci]` かつ `should_publish == 'true'` かつ `refs/heads/master` の `push` / `workflow_dispatch` | `contents: read`, `pages: write`, `id-token: write` | `concurrency: { group: pages-deploy, cancel-in-progress: false, queue: max }` と `environment: github-pages` 配下で実行。最新 `origin/master` を取得し [`scripts/ci/check-pre-deploy-gate.ts`](../scripts/ci/check-pre-deploy-gate.ts) で公開直前ゲートを検証 → `actions/deploy-pages@v5` で **検証済み同一 artifact をそのまま公開** → [`scripts/smoke-test-live-pages.ts`](../scripts/smoke-test-live-pages.ts) で本番実 URL スモークテスト                                                                                                                                                   |

### ビルド情報の正確性とクリーンワークツリー保証

- `build-info.json` には `commitSha`（40 桁完全 SHA）・`shortSha`・`commitUrl`・`dirty`・`builtAt`・`packages`・`releaseStatus: "development"`・`npmPublished: false`・`publishMode`・`targetRef`・`site` を出力し、Editor（ヘッダーのヘルプメニュー＆下部フッター）および Docs（バナー・トップヒーロー・フッター）へ同一の情報を埋め込みます。
- ローカル開発で未コミット変更がある場合は `dirty: true`（UI では `<shortSha>-dirty`）として明示識別します。`.gitignore` 済みのビルド生成物（`dist/` / `dist-pages/` / `.blume/` 等）の存在は `dirty` と区別されます。
- CI の公開可能実行では `GRADATOR_REQUIRE_CLEAN_WORKTREE=1` を有効化し、チェックアウト SHA と `HEAD` の一致およびビルド前後の `dirty === false` を検証して、未コミット変更を含む成果物の公開を拒否します。

---

## Auto / Pinned 永続公開モードと操作手順

公開モードは `master` ブランチ上のレビュー可能な設定ファイル [`.github/pages-publish.json`](../.github/pages-publish.json) を正本として永続管理します。変更には `master` へのマージ権限（ブランチ保護・PR レビュー）が適用されるため、追加の広権限 PAT なしで監査性と権限管理を両立できます。

```json
{
  "version": 1,
  "mode": "auto",
  "pinnedSha": null,
  "note": "Persistent GitHub Pages publish policy on master."
}
```

### モード仕様

- **`auto`（既定）**:
  - `master` への `push` ごとに全検証を実行し、成功した同一 artifact を自動公開します。
  - `auto` 中に過去のコミット SHA / タグを `workflow_dispatch` で指定すると、次回の `master` push で意図せず上書きされるドリフトを防ぐため **明示エラーで拒否** します。過去版を持続的に公開する場合は先に `pinned` へ切り替えてください。
- **`pinned`**:
  - `pinnedSha`（40 桁小文字 hex・`master` 履歴上・#20 互換必須）に指定されたコミットのみを公開許可します。
  - 固定中も `master` への通常 `push` では通常 CI（フォーマット・Lint・Unit・Build・Docs・E2E・統合 Pages 検証＋`pinnedSha` 妥当性確認）が継続しますが、**新しい `master` は自動公開されません**。

### 操作手順

#### 1. 特定コミットへ固定して公開する（Pin / ロールバック）

1. 固定したいコミット SHA（40 桁、#20 以降の `master` 履歴）を確認する。
2. PR（または管理者のコミット）で `.github/pages-publish.json` を以下に更新して `master` へマージする（PR の CI で `pinnedSha` の到達性と #20 互換性が自動検証されます）。
   ```json
   {
     "version": 1,
     "mode": "pinned",
     "pinnedSha": "<40-char-commit-sha>",
     "note": "Pinned to <reason>"
   }
   ```
3. GitHub の **Actions** → **CI** → **Run workflow** を開く。
   - **Use workflow from**: `Branch: master`（`master` 以外は拒否されます）
   - **target_ref**: 空欄（`pinnedSha` を自動採用）または同じ `<40-char-commit-sha>` / 対応タグ名
4. ワークフローが信頼済み `master` の定義で対象コミットをフル検証・統合ビルドし、公開直前ゲート通過後にデプロイおよび本番スモークテストを実行します。

#### 2. 固定先を別のコミットへ変更する（Repin）

1. `.github/pages-publish.json` の `pinnedSha` を新しい 40 桁 SHA へ更新し `master` へマージする。
2. **Actions** → **CI** → **Run workflow**（`master`）を実行して新しい固定版を検証・公開する。

#### 3. Auto モードへ復帰し最新 `master` を公開する（Resume Auto）

1. `.github/pages-publish.json` を `"mode": "auto", "pinnedSha": null` に戻して `master` へマージする。
2. マージに伴う `master` の `push` ワークフローが最新 `master` を新たに全検証し、自動で公開します（必要に応じて `workflow_dispatch` で明示再実行も可能）。

---

## 対応する過去バージョンの範囲と拒否条件

- **対応範囲**: Issue #20 の統合基盤導入コミット以降（[`scripts/lib/pages-contract.json`](../scripts/lib/pages-contract.json) に `"integratedPagesVersion": 1` と `build:pages` / `verify:pages` / `test:pages` / `verify:docs` / `test:docs` を備える `master` 履歴上のコミット）。
- **明示拒否される対象**:
  - Issue #20 導入前の旧版（#19 / #25 等）：Editor のみ誤公開したり別コミットの Docs を混在させたりしないよう、ビルド前に明示エラーで拒否し現在の公開サイトを維持します（互換アダプターは設けていません）。
  - `master` 履歴に到達しないコミット（fork・未マージ PR・任意ブランチ）。
  - ブランチ名（`master`, `refs/heads/...`, `origin/...`）や相対参照（`HEAD~1`, `master^`）などの不正 `target_ref`。
  - `master` 以外から起動された `workflow_dispatch`。

---

## 並行制御・公開直前ゲート・構造的制約と復旧手順

### `concurrency`（`queue: max`）と公開直前ゲート

- `deploy-pages` ジョブは全公開経路（`push` Auto / `workflow_dispatch` Auto / `workflow_dispatch` Pinned）で単一の並行グループ `pages-deploy` を共有し、GitHub Actions 公式仕様の **`cancel-in-progress: false` + `queue: max`**（最大 100 件まで待機キュー保持）を採用しています。
- 従来の `queue: single`（待機枠 1 件）では、古いコミットの CI が最新コミットより遅れて完了した場合に待機中の最新デプロイが古いジョブで置き換えられて消失する問題がありましたが、`queue: max` により最新デプロイジョブの消失を防ぎます。
- 各ジョブは `actions/deploy-pages@v5` 実行直前に最新 `origin/master` をチェックアウトし、計画時のモード・対象 SHA・検証済み `build-info.json`（SHA / `dirty: false` / SHA-256 ダイジェスト）・`artifact_id` と最新 `origin/master` の `.github/pages-publish.json` および `HEAD` を照合します。
  - `push`（Auto）の古いジョブが新しい `master` コミットや `pinned` 切替に追い越されていた場合は、デプロイせず警告・Job Summary を残して安全にスキップします。
  - `workflow_dispatch` 実行中にポリシーが変更されていた場合は、明示的に失敗（exit 1）して未公開を通知します。

### 構造的制約（TOCTOU 窓）と復旧手順

- GitHub Pages のデプロイ API には compare-and-swap がないため、**公開直前ゲートの完了から `actions/deploy-pages@v5` の反映完了までの数秒〜数十秒の間** に `master` の `.github/pages-publish.json` が更新された場合、完全なハードウェア原子性は保証できません。
- 仮にこの微小な窓で意図しない版が反映された場合は、対象 SHA（または最新 `master`）が `build-info.json` に記録されるため、以下の手順で即座に復旧できます。
  1. `auto` モードで最新 `master` へ揃えたい場合：**Actions** → **CI** → **Run workflow**（`master`, `target_ref` 空欄）を実行。
  2. 特定の安定版へ戻したい場合：`.github/pages-publish.json` を `mode: "pinned"`・安定版 SHA に更新して `master` へマージし、**Run workflow** を実行。

### 公開後スモークテスト失敗時の扱い（自動ロールバックなし）

- `actions/deploy-pages@v5` 成功後に [`scripts/smoke-test-live-pages.ts`](../scripts/smoke-test-live-pages.ts) が本番実 URL に対して軽量 HTTP スモークテストを実行します。
- GitHub Pages CDN の反映遅延は `build-info.json` の `commitSha` 一致まで上限付きリトライ（既定: 最大 12 回 × 10 秒）で待機し、遅延と異常を区別します。
- スモークテストが失敗した場合、**サイト自体はすでに公開済み** であることを Job Summary とエラーログへ明示通知し、**自動ロールバックは行いません**。ログで失敗項目と `build-info.json` を確認のうえ、人間の判断で上記 Pin 手順または `git revert` により復旧してください。

---

## ローカルでの統合ビルド・検証・プレビュー手順

```bash
# 1. /gradator2/ 向けに Core/CSS を 1 回ビルドし、Editor + Docs + 404 + build-info + root llms.txt を dist-pages/ へ統合ステージング
npm run build:pages

# 2. 統合 artifact の静的監査（38 ページ・AI 成果物・隠しファイル・build-info・404）＋ Playwright 統合 E2E
npm run test:pages

# 3. 厳密サブパス＋カスタム 404 対応サーバーでローカルプレビュー
#    Editor: http://127.0.0.1:4174/gradator2/
#    Docs:   http://127.0.0.1:4174/gradator2/docs/
npm run preview:pages
```

将来の独自ドメイン（ルート `/`）や任意サブパスをローカル検証する場合:

```bash
# ルート "/" 構成
GRADATOR_SITE_ORIGIN="https://gradator.example.com" GRADATOR_BASE_PATH="" npm run build:pages
GRADATOR_SITE_ORIGIN="https://gradator.example.com" GRADATOR_BASE_PATH="" npm run test:pages

# カスタムサブパス構成
GRADATOR_SITE_ORIGIN="https://preview.example.com" GRADATOR_BASE_PATH="/custom/sub/" npm run build:pages
GRADATOR_SITE_ORIGIN="https://preview.example.com" GRADATOR_BASE_PATH="/custom/sub/" npm run verify:pages
```

独立した Docs 開発・検証コマンドも引き続きそのまま利用できます:

```bash
npm run dev:docs
npm run build:docs
npm run verify:docs
npm run test:docs
npm run preview:docs
```

ローカルで `npm run dev`（Editor）と `npm run dev:docs`（Docs）を同時起動して相互リンクを確認したい場合は、`VITE_GRADATOR_DOCS_URL` を指定します:

```bash
VITE_GRADATOR_DOCS_URL="http://127.0.0.1:4175/gradator2/docs/" npm run dev
```

---

## GitHub Pages 初期設定・権限要件（管理者向け）

1. **Settings** → **Pages** → **Build and deployment** の **Source** を **`GitHub Actions`** に設定する。
2. **Settings** → **Environments** → **`github-pages`** の **Deployment branches and tags** を `master` ブランチのみ許可に制限する。
3. `master` ブランチ保護ルールで PR レビュー必須を設定しておくと、`.github/pages-publish.json` の変更（Pin / Repin / Auto 復帰）も自動的にレビュー・監査対象になります。

---

## 公開後の手動確認チェックリスト

本番反映後（または大きな構成変更のデプロイ後）に以下を確認します。

1. **Editor (`https://mtsgi.github.io/gradator2/`)**:
   - HTTP 200 で表示され、DevTools Network に 404 / Console エラーがないこと。
   - ヘッダーの **Docs** ボタンおよび **ヘルプ** メニュー（Documentation / Editor Guide / API Reference / Playground / GitHub Repository）が新しいタブで開き、編集中のグラデーション・未保存状態が維持されること。
   - モバイル幅（375px）で横スクロールが発生しないこと。
2. **Docs (`https://mtsgi.github.io/gradator2/docs/`)**:
   - 日本語トップ・英語トップ（`/docs/en/`）・深い URL・Playground・日英検索が動作すること。
   - 「エディタを開く / Open Editor」CTA および本文/フッターリンクから Editor へ戻れること。
3. **ビルド情報 (`build-info.json` と UI の一致)**:
   - `https://mtsgi.github.io/gradator2/build-info.json` の `commitSha` が公開対象コミットと一致し、`dirty: false` / `npmPublished: false` であること。
   - Editor（ヘルプメニュー・フッター）と Docs（バナー・トップ・フッター）のコミットリンクが同じ実コミットを指すこと。
4. **AI 向け静的ファイル**:
   - `https://mtsgi.github.io/gradator2/llms.txt`（案内用）と `https://mtsgi.github.io/gradator2/docs/llms.txt`・`llms-full.txt`・`api/docs/pages.json`・`openapi.json`・`.well-known/agent-skills/index.json` が HTTP 200 で取得できること。
5. **カスタム 404**:
   - 存在しない URL（例: `https://mtsgi.github.io/gradator2/nonexistent-check/`）が **HTTP 404** で日英併記の Gradator 2 カスタム 404 ページを返し、Editor / Docs への復帰リンクが機能し、自動リダイレクトしないこと。

---

## 将来の独自ドメイン移行手順（参考・今回対象外）

1. DNS 設定および **Settings** → **Pages** → **Custom domain**（＋ **Enforce HTTPS**）を設定する。
2. **Actions** → **CI** → **Run workflow**（`master`）を実行すると、`actions/configure-pages@v6` が `origin: "https://<domain>"`・`base_path: ""` を出力し、Editor（`/`）・Docs（`/docs/`）・相互リンク・canonical・sitemap・`llms.txt`・静的 JSON API・`404.html`・`build-info.json` が自動で独自ドメイン向けに再ビルド・検証・公開されます。
