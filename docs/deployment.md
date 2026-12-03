# GitHub Pages デプロイ・運用ガイド

Gradator 2 の Web エディタ（`apps/web`）を GitHub Pages へ自動公開するための CI/CD 構成、初期設定、公開後の確認手順、および障害時の再実行・復旧手順をまとめます。

## 公開構成と URL

- **公開 URL（プロジェクトサイト）**: `https://mtsgi.github.io/gradator2/`
- **現在の公開対象**: `apps/web`（Linear Interactive Editor）のみをサイトルート（`/gradator2/`）へ配置します。
- **DEV 限定ハーネスの除外**: `apps/web/src/main.ts` の `?harness=ui-foundation` は `import.meta.env.DEV` ガード配下の動的インポートとなっており、本番ビルドから完全に除外されます（静的検査・実ブラウザ E2E の両方で非混入を検証しています）。

### 将来のドキュメント統合（Issue #19 / #20）

現在は `apps/web` のみを公開していますが、`scripts/build-pages.ts` が単一のステージングディレクトリ `dist-pages/` を組み立てて `actions/upload-pages-artifact` に渡す構成としています。

今後、Issue #19 で `apps/docs` を構築し、Issue #20 で統合する際は、以下のように単一 artifact へ統合する想定です。

```text
dist-pages/
├─ index.html       # -> https://mtsgi.github.io/gradator2/       （apps/web）
├─ favicon.svg
├─ assets/
└─ docs/            # -> https://mtsgi.github.io/gradator2/docs/  （apps/docs, #20 で追加予定）
```

この構成により、ドキュメントを統合してもエディタの既存 URL（`/gradator2/`）や GitHub Actions のアップロード・デプロイ構造を変更せずに拡張できます。

---

## CI/CD の仕組み

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) で検証から Pages デプロイまでを 3 つの job に分離して実行します。

| Job                                       | 実行条件                                                                              | 付与権限（最小権限）              | 主な処理                                                                                                                                                                                                    |
| ----------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci` (`Validate & Build`)                 | `pull_request` / `push` (`master`, `main`) / `workflow_dispatch`                      | `contents: read`                  | `fmt:check` / `lint`（型チェック含む） / `npm test` / `npm run build` / Playwright E2E（dev） / `/gradator2/` 本番ビルド＋`npm run test:pages`                                                              |
| `build-pages` (`Build Pages Artifact`)    | `ci` 成功後、かつ `master` ブランチの `push` または `workflow_dispatch` のみ          | `contents: read`, `pages: read`   | 同一コミット（`github.sha`）をチェックアウト → `actions/configure-pages` で `base_path` 取得 → `npm ci` → `npm run build:pages` → `npm run verify:pages` → `actions/upload-pages-artifact`（`dist-pages/`） |
| `deploy-pages` (`Deploy to GitHub Pages`) | `build-pages` 成功後、かつ `master` ブランチの `push` または `workflow_dispatch` のみ | `pages: write`, `id-token: write` | `github-pages` environment に対し `actions/deploy-pages` でアップロード済み artifact を公開                                                                                                                 |

### 安全性・運用の設計ポイント

- **同一コミット・検証通過後のみ公開**: `build-pages` は `needs: ci` に依存し、同一 workflow run・同一コミット SHA の全検証（フォーマット・Lint・型チェック・Unit Test・通常ビルド・dev E2E・`/gradator2/` 本番サブパス検証）が成功した場合のみ実行されます。
- **PR・CI 失敗時の非公開**: Pull Request や `master` 以外のブランチでは `build-pages` / `deploy-pages` がスキップされます。`ci`・`build-pages`・`deploy-pages` のいずれかが失敗した場合も新しい成果物は公開されず、既存の公開サイトが維持されます。
- **必要最小限の権限**: ワークフロー既定権限を `contents: read` に制限し、`pages: write` / `id-token: write` は実際の公開を行う `deploy-pages` job のみに付与します。`gh-pages` ブランチへの直接 push 方式は使用しません。
- **並行デプロイ競合の防止**: `deploy-pages` job に `concurrency: { group: pages, cancel-in-progress: false }` を設定し、並行デプロイを直列化しつつ、実行中の本番デプロイが途中キャンセルされないようにしています。
- **Vite `base` の環境別切替**:
  - `apps/web/vite.config.ts` は既定で `base: '/'` を使うため、ローカル開発（`npm run dev` / `npm run build` / `npm run test:e2e`）へ影響を与えません。
  - 環境変数 `GRADATOR_BASE_PATH` でベースパスを上書きでき、`apps/web/src/lib/base-path.ts` が先頭・末尾スラッシュを正規化します。
  - `build-pages` job では `actions/configure-pages` の出力 `steps.pages.outputs.base_path` を `GRADATOR_BASE_PATH` へ渡します（プロジェクトサイトでは `"/gradator2"` → `"/gradator2/"`、将来の独自ドメイン移行時は `""` → `"/"`）。

---

## GitHub Pages の初期設定と初回公開手順（リポジトリ管理者向け）

リポジトリ上で GitHub Pages が未有効化の場合、以下の手順で初期設定と初回公開を行います。

### 1. GitHub Pages の公開ソースを設定する

1. GitHub リポジトリの **Settings** → **Pages** を開く。
2. **Build and deployment** の **Source** で **`GitHub Actions`** を選択する。
3. 続けて **Settings** → **Environments** → **`github-pages`**（初回デプロイ時または Pages 有効化時に作成されます）を開き、**Deployment branches and tags** で `master` ブランチのみデプロイ許可になっていることを確認する（必要に応じて `Selected branches and tags` で `master` を明示指定）。

> **注意**: `actions/configure-pages` は GitHub Pages API から公開設定を取得します。PR マージ前に Step 1 を完了しておくと、マージ直後の `master` CI から初回公開まで自動で完了します。もし PR を先にマージして `build-pages` が `Get Pages site failed` で失敗した場合は、Step 1 を設定したあとに後述の「失敗時の再実行手順」から `master` のワークフローを実行してください。

### 2. PR をマージして初回公開を実行する

1. PR 上の `Validate & Build`（`ci` job）がすべて成功し、`Build Pages Artifact` / `Deploy to GitHub Pages` がスキップされていることを確認する。
2. PR を `master` ブランチへマージする。
3. **Actions** タブで `master` の `CI` ワークフロー実行を開き、`Validate & Build` → `Build Pages Artifact` → `Deploy to GitHub Pages` の順に成功することを確認する。
4. `Deploy to GitHub Pages` job に表示される公開 URL（`https://mtsgi.github.io/gradator2/`）を確認する。

---

## ローカルでのサブパス本番ビルド・動作確認手順

手元でも GitHub Pages と同一のサブパス構成（`/gradator2/`）でビルド・検証・ブラウザ確認ができます。

```bash
# 1. /gradator2/ 向けに全パッケージと apps/web をビルドし dist-pages/ へステージング
npm run build:pages

# 2. 静的監査（アセット実在・base 整合・DEV ハーネス非混入）＋ Playwright E2E を実行
npm run test:pages

# 3. 厳密サブパス配信サーバーを起動してブラウザで確認（既定: http://127.0.0.1:4174/gradator2/）
npm run preview:pages
```

独自ドメイン想定（ルート `/` 配信）をローカルで検証する場合は、`GRADATOR_BASE_PATH=""` を明示指定します。

```bash
GRADATOR_BASE_PATH="" npm run build:pages
GRADATOR_BASE_PATH="" npm run test:pages
```

> `scripts/serve-pages.ts` は設定されたベースパス（既定 `/gradator2/`）以外へのリクエストに対して 404 を返すため、ルート固定パス（例: `/assets/...` や `/favicon.svg`）への誤参照をローカルで確実に検出できます。

---

## 公開後の確認手順チェックリスト

初回公開後、または大きな UI / ビルド構成変更のデプロイ後に、ブラウザで `https://mtsgi.github.io/gradator2/` を開いて以下を確認します。

1. **URL・リダイレクト確認**
   - `https://mtsgi.github.io/gradator2/` が HTTP 200 で表示されること。
   - 末尾スラッシュなしの `https://mtsgi.github.io/gradator2` にアクセスした場合も `/gradator2/` へリダイレクトされて正常表示されること。
2. **アセット読み込み・エラーゼロ確認（ブラウザ DevTools）**
   - **Network** タブで HTML・JS（`/gradator2/assets/*.js`）・CSS（`/gradator2/assets/*.css`）・favicon（`/gradator2/favicon.svg`）がすべて `200`（または `304`）で読み込まれ、`404` や失敗リクエストがないこと。
   - **Console** タブにエラーや未処理例外が出ないこと。
3. **エディタ基本操作と CSS コピー確認**
   - Interactive Canvas のプレビューと方向ガイド、角度プリセット（例: `90°`）、Stop の追加・ドラッグ・色変更がリアルタイムに反映されること。
   - `CSS をコピー` ボタンで生成された CSS がクリップボードへコピーされ、完了フィードバックが表示されること。
   - ヘッダーの `GitHub` リンクが正常に開き、未実装ドキュメントへの壊れたリンクが存在しないこと。
4. **DEV 限定ハーネス非公開の確認**
   - `https://mtsgi.github.io/gradator2/?harness=ui-foundation` を開いた際、UI Foundation Harness ではなく通常の Linear Interactive Editor が表示され、エラーが出ないこと。

---

## 失敗時の再実行・復旧手順

CI やデプロイが失敗した場合でも、新しい artifact の公開は実行されないため、**直前に成功していた公開サイトがそのまま維持されます**。原因に応じて以下の手順で復旧してください。

### ケース 1: 一時的なネットワーク障害・GitHub Pages 初期設定漏れによる失敗

- **既存 run の再実行**:
  1. GitHub の **Actions** タブで失敗した `master` の `CI` ワークフロー実行を開く。
  2. 右上の **Re-run jobs** → **Re-run failed jobs** を実行する（`ci` が成功していれば `build-pages` / `deploy-pages` から再開されます）。
- **手動トリガーでの全再検証・再公開（`workflow_dispatch`）**:
  1. **Actions** タブ → 左メニューから **CI** を選択する。
  2. **Run workflow** をクリックし、Branch に **`master`** を選択して実行する。
  3. 手動実行でも必ず `ci` job の全検証を通過してから `build-pages` → `deploy-pages` が実行されます。

### ケース 2: 公開後に不具合が見つかり、直前の正常状態へロールバックしたい場合

GitHub Pages の公式 Actions デプロイでは `master` の最新正常コミットを真実源として管理するため、**`git revert` によるロールバック PR** を推奨します。

1. `master` から復旧用ブランチを作成し、問題のあるコミットを `git revert <commit-sha>` で取り消す。
2. ローカルで `npm run check && npm test && npm run build && npm run test:e2e && npm run build:pages && npm run test:pages` の成功を確認する。
3. PR を作成して CI 通過後に `master` へマージすると、自動的に復旧版が GitHub Pages へ再公開されます。

---

## 将来の独自ドメイン移行手順

将来的に独自ドメイン（例: `https://gradator.example.com/`）へ移行する場合も、アプリケーションやワークフローのコード変更は不要です。

1. DNS レコードを設定し、GitHub リポジトリの **Settings** → **Pages** → **Custom domain** に独自ドメインを設定する（**Enforce HTTPS** を有効化）。
2. 設定後、**Actions** タブから `CI` ワークフローを `master` ブランチで手動実行（`Run workflow`）する。
3. `actions/configure-pages@v6` が `base_path: ""` を出力し、`apps/web/src/lib/base-path.ts` が自動的に `base: "/"` へ正規化してビルド・検証・デプロイします。
4. 公開後、独自ドメインのルート URL（`/`）で「公開後の確認手順チェックリスト」の各項目を確認する。
