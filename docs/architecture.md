# アーキテクチャ

Gradator 2は、再利用可能かつフレームワーク非依存なTypeScriptパッケージを中心に構成するCSSグラデーションのビジュアルエディタです。

## リポジトリ構成

```text
gradator2/
├─ apps/
│  ├─ docs/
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
parseGradient(source, options?);
parseDeclaration(source, options?);
serializeGradient(gradient, options?);
serializeDeclaration(gradient, options?);
```

初期実装では、元のCSS表記を完全に保持するlossless parserではなく、ビジュアルエディタで扱いやすい意味的なモデルへの変換を優先します。

### `apps/web`

Gradator 2のビジュアルエディタです。

GradientのルールをVueコンポーネント側へ重複実装せず、`core`と`css`の公開APIを利用します。

UI基盤の構成と設計方針:

- **Reka UI の採用方針（Stable プリミティブ限定）**: `reka-ui` 2.12.x（通常 VDOM エントリーポイント）の **Stable プリミティブ**（`ConfigProvider` / `Slider` / `NumberField` / `Select` / `Switch` / `Popover` / `Dialog`）を `apps/web/src/components/ui/` の薄いラッパー群で利用します。Reka UI 2.12 時点で Alpha ステータスである Color 系プリミティブ（`ColorArea` / `ColorSlider` / `ColorField` / `ColorSwatch`）は採用を見送り、Stable プリミティブと独自 2D HSV カラーエリア（`UiColorArea2d`）を組み合わせて `UiColorPicker` を構成します（将来の Stable 昇格・メジャー更新時の再評価は許容）。Stop 編集トラックなど Gradient 固有の操作系も必要に応じて独自コンポーネントとします。
- **CSS Custom Properties によるデザイントークン（Dark Studio / Graphite）**: `apps/web/src/styles/tokens.css` と `base.css` に無彩色ダーク基調（Canvas `#111318` / Background `#17191E` / Surface `#23262C` / Control `#30343D` / Border `#3B3F49` / Text `#E8EAF0` / Muted `#969BA8` / Accent `#818CF8`）のフラットなサーフェス階層・境界線・テキスト・フォーカスリング・状態色・余白・角丸（4〜6px）・`z-index`・タッチターゲット最小サイズ（`44px`）・`prefers-reduced-motion` 対応をセマンティックトークンとして集約し、ユーザーが作成するグラデーションを主役にします。
- **ワークスペース型 `linear-gradient` / `radial-gradient` / `conic-gradient` エディタと Interactive Canvas**:
  - **実 CSS プレビュー + SVG ガイド分離**: プレビュー矩形および水平 Stop トラックの描画には `@gradator/css` の `serializeGradient()` が生成した実際の CSS をそのまま適用し、独自のグラデーション描画エンジンは持ちません。SVG オーバーレイは編集ガイド・ハンドルのみを担当し、共通シェル `GradientCanvas` と種別固有ガイド `LinearCanvasGuide` / `RadialCanvasGuide` / `ConicCanvasGuide` を同一スロットへ分離接続しています。種別切替時は互換性のある Stop・色・Repeating・選択中 Stop を共通維持しつつ、種別ごとの最終ジオメトリ（Linear の `direction`、Radial の `shape`/`size`/`position`、Conic の `angle`/`position`。Conic 初回切替時は明示的な `from 0deg at 50% 50%`）をセッション内メモリで互いに独立して保持・復元します。非互換単位（`Length` ↔ `Angle`）を含む種別切替時は、進行中の保留編集を先に確定したうえで影響する全 `ColorStop` / `ColorHint` の変更・削除内容を確認ダイアログ（`UiDialog`）へ明示し、確認時点のモデルスナップショットとの整合性を承認時にも検証（状態変化時は再検査・再確認を要求）し、承認後のみ `setGradientKind()` + `validateGradient()` でアトミックに適用します。
  - **Linear 幾何計算と矩形外ハンドル（`apps/web/src/lib/linear-geometry.ts`）**: プレビュー矩形 $(W, H)$・角度 $\theta$ に対し $u = (\sin\theta, -\cos\theta)$、$L = |W\sin\theta| + |H\cos\theta|$、$S = C - uL/2$、$E = C + uL/2$ を計算します。Stop・角度ハンドルの当たり判定は全角度で等方的な円形（半径 `18px`）とし、角度ハンドルを 100% 端点の外側 `40px` へ離して SVG 最前面に配置することで、`135deg` を含む全 360° で端点 Stop と角度ハンドルの当たり判定重複を防ぎます。さらに全ヒット円を含む最大軌道半径からプレビュー矩形サイズを閉形式で算出するため、全 360°・全比率（既定 `1:1`、`4:3` / `16:9` / `9:16`）で矩形外ハンドル（延長部は破線表示）が欠けず、ガイド表示切替や種別切替でもプレビュー位置・サイズ・CSS は変化しません。
  - **Radial 幾何計算・当たり判定分離・相対デルタ（`apps/web/src/lib/radial-geometry.ts` / `RadialCanvasGuide.vue` / `RadialInspectorControls.vue`）**: CSS Images Level 3 / 4 に準拠し、Circle / Ellipse の 4 種 Extent（`closest-side` / `farthest-side` / `closest-corner` / `farthest-corner`、corner extent の縦横比保持拡大 $\sqrt{2}$）と Custom 半径（Circle `<length>`・Ellipse 幅/高さ基準 `<length-percentage>`）、省略値の実効解決、プレビュー外中心・ゼロ半径・巨大半径を純粋計算します。中心ハンドル（十字クロスヘア `⊕`）を `(cx, cy)` に配置し、Stop ハンドルを右方向グラデーションレイの下側へ垂直ピン吊り下げ（Fine `38px` / ヒット半径 `18px`、Coarse `(pointer: coarse)` `46px` / ヒット半径 `22px` = 直径 `44px`）、X 半径（左）・Y 半径（上）に最小ステム延長（`40px` / `48px`）とステージ内縁クランプ・下端クランプ時のピン自動反転・クランプ後衝突/重複 Stop 検出を備えます。全ドラッグは開始時の実効半径・単位・プレビュー寸法スナップショット基準の相対デルタで行い、Extent→Custom 移行・狭半径・クランプ間のジャンプと押下のみでの暗黙変換を防止し、ドラッグ中の寸法変化（画面回転・折りたたみ開閉等）時は安全終了します。相対単位（`em`/`rem`/`vw` 等）や非 `%` Stop には推測値による自動変換を禁止し、厳密換算可能な場合（`%`⇄`px`・絶対長・`keyword`/絶対長 `edge-offset`）の「換算」と明示的な「置き換え/リセット」を明確に区別します。
  - **Conic 幾何計算・実座標衝突判定・継ぎ目クランプ・単位精度・分割円弧（`apps/web/src/lib/conic-geometry.ts` / `ConicCanvasGuide.vue` / `ConicInspectorControls.vue`）**: CSS Images Level 4 に準拠し、`0deg` を上方向・時計回り（`1turn = 360deg = 400grad = 2π rad = 100%`）として中心（クロスヘア `⊕`）・開始角度（内側ポインタ）・Stop（外側リング）の直接操作を独立させます。`0%` と `100%` の Stop ハンドルおよび同一・近接位置の Stop は角度を変えずに半径方向へ分離し、モバイルステージ高（`316px`）と合わせて初期状態で全ハンドルの非重複を確保します。さらに固定半径だけに頼らず、ステージ内縁クランプ後の実座標を用いて全ハンドル（中心・開始角度・全 Stop）の総当たり衝突判定（`dist < 2 * hitRadius`）を実施し、密集やエッジクランプで分離できないハンドルは Canvas ドラッグを無効化して Inspector / Stop 一覧へ安全にフォールバックします。Stop のドラッグは連続アンラップ角度差分で `[0%, 100%]`（`[0, 1turn]` 相当）へクランプして `0° / 360°` の継ぎ目でのジャンプを防ぎ、元の単位（`%` / `deg` / `rad` / `grad` / `turn`）を維持します（新規追加は `%`）。Stop・開始角度の明示的な単位換算（`convertConicPositionUnit` / `convertConicAngleUnit`）では表示丸めやドラッグスナップを分離し、小数丸めを行わず浮動小数点数で表現可能な精度を維持することで、微小値・360° 近傍・範囲外値・混在単位ハードストップの位置や範囲内外判定が単位変更だけで変化しないことを保証します。範囲外 Stop（`< 0%` または `> 100%` 相当）は Stop 一覧でのみ位置編集可能とし、Canvas・Stop トラックでは円周折り返しや暗黙クランプを行わず範囲外表示・選択のみを提供します。Repeating 有効時は基準周期のみを強調表示（複製ハンドルなし）し、厳密な 1 周（`360°` / `100%`）と 1 周未満（`359.99°` 等）を厳密に区別したうえで、`180°` 超の円弧は 2 本の SVG 円弧コマンドへ分割描画します。
  - **Stop 編集・交差・ハードストップ・Repeating（`apps/web/src/lib/stop-helpers.ts`）**: 追加時の初期色は独自補間を持たず選択/直前 Stop の `Color` を色空間・精度ごとコピーします。ドラッグ・数値入力とも編集対象 Stop が比較可能な隣接 Stop（Linear / Radial は `%`、Conic は `%` / `deg` / `rad` / `grad` / `turn` の混在比較を含む）を厳密に越えた場合のみ `updateStop()` + `moveStop()` を 1 トランザクションでアトミック実行し、同値（ハードストップ）の順序を安定保持しつつ一覧の `↑` / `↓` で入替・複製・個別選択を可能にしています。未編集の逆順・`ColorHint`・省略位置・非 `%` 長さ単位は暗黙変換せず、Radial に非 `%` Stop が含まれる場合や Conic の角度→`%` 換算がオーバーフローする場合は水平トラック背景を省略フォールバックします。Conic の水平 Stop トラック背景は元モデルや出力 CSS を一切改変せず、角度 Stop / Hint を `%` へ投影した一時的な Linear 表示モデルを `serializeGradient()` へ渡して生成します。Repeating 有効時も Stop 位置を変更せず、基準周期区間（Radial では周期境界リング、Conic では基準周期円弧と水平トラックの基準周期ブラケット）をハイライト表示します。
  - **ドラッグ粒度・スナップ・数値精度の両立（`UiNumberField.vue` / `apps/web/src/components/ui/number-field-precision.ts`）**: ポインタードラッグは操作しやすい刻み（Linear / Conic 角度 `1°`/`Shift 15°` 等、Stop・中心 X/Y・半径 `%` は `1%`/`Shift 5%`、半径 `px` は `1px`/`Shift 10px`）とする一方、数値入力（`UiNumberField`）では任意の小数精度・範囲外値（中心のプレビュー外入力、Conic Stop の負値・100% 超）をそのまま保持します。特に `rad` 等の高精度値では表示丸め（`maximumFractionDigits: 4` による `2π rad` の `"6.2832"` 表示）とモデル精度を厳密分離し、未変更のフォーカス・Enter・Tab・blur・不正文字入力による再コミット（`2π rad` の範囲外化）を防止します。CSS 出力は `CSS宣言`（既定 `background-image`） / `関数のみ` とも Serializer 出力と同一のプレーン等幅文字列を表示・コピーします。
- **常設カラー編集パネル分離と色モデル変換アダプタ（`UiColorEditorPanel.vue` / `apps/web/src/lib/color-adapter.ts`）**:
  - `#18` の `UiColorPicker` から色編集パネル本体（2D HSV・独立 S/V レンジ・Hue・Alpha・HEX・sRGB / HSL 明示切替・チャンネル数値入力）を `UiColorEditorPanel` として分離し、デスクトップ常設インスペクターおよびモバイル `色` タブで共有します（`UiColorPicker` は `UiPopover` + `UiColorEditorPanel` の薄いラッパーとして互換維持）。
  - `@gradator/core` の `Color`（`srgb` / `hsl`）と UI 編集表現（2D HSV・HEX・表示用 CSS 文字列）の相互変換を担当し、RGB / HSL / HSV チャンネルの数値精度保持、`Color.space` 保持、Alpha 単独変更、未編集 HEX / 数値入力の no-op、HSL 無彩色 Hue 保持、HSV 黒色彩度保持、Stop 切替・タブ切替時の明示セッション同期と保留確定を維持します。
- **`shallowRef` による immutable 状態管理とリークレスなジェスチャ追跡（`useGradientState.ts` / `useGestureTransactions.ts`）**:
  - `shallowRef<Gradient>` を単一の真実源とし、公開時はディープ Proxy 化を避ける `computed` 経由で生の immutable スナップショットを返します。`validation` / `serialization` / `declaration` / `horizontalTrackCss` / `repeatingPeriod` / `conicRepeatingPeriod` / `functionName` 等の派生状態も `computed` で導出します。
  - `applyOperation()` では Gradient 全体の暗黙正規化を行わず、正規化は編集対象フィールド（角度・色チャンネル・`-0` 等）に限定することで、編集対象外の Stop やジオメトリの値・オブジェクト参照を保持します。
  - ドラッグ中の連続更新（`live`）と確定操作（`commit`）を分離し、将来の Undo / Redo 履歴管理へ接続できる `onCommit` フックを備えます。`useGestureTransactions` と `useGradientState` は `operationKey`・`transactionId` に加えて `gestureId` 単位でトランザクション境界を識別するため、Canvas 角度ハンドルと角度ダイヤル、Canvas Stop と水平 Stop トラックのように同一 `operationKey` を共有する異なる UI 操作が交差しても先行操作を自動確定してから新規トランザクションを開始し、後続操作のキャンセルで先行操作の確定結果が巻き戻ることを防ぎます。また進行中・中断済み・終了済みジェスチャを分離管理し、`#18` の 64 件上限による古い操作再開リスクを解消しています。確定時は構造的な値等価（`isSameGradient()`）を判定し、開始時と同値へ戻った操作は no-op として不要な commit を発火しません。
  - すべてのポインター操作系（Linear / Radial / Conic Canvas ハンドル・空白クリック・Stop トラック・角度ダイヤル・2D カラーエリア・スライダー）で `setPointerCapture`、`pointerup` 1 回確定（空白クリックの領域外リリース時は追加抑止）、`pointercancel` 開始前スナップショット復元（Radial / Conic の 2 軸中心更新・Extent→Custom 移行・Conic 開始角度回転・Stop 交差順序復元を含む）、`lostpointercapture` 安全終了、ガイド非表示・種別切替・Stop 切替・タブ切替・アンマウント時の保留自動確定、およびマルチタッチでのアクティブポインター保護を徹底します。Canvas ガイド（`RadialCanvasGuide` / `ConicCanvasGuide` では `pointer-capture.ts` を再利用、`LinearCanvasGuide` の既存実装は無改変維持）と水平 Stop トラックでは選択や Stop 交差時の DOM 並び替えによる `lostpointercapture` を防ぐため静止親要素（`<svg>` / `.stop-track__bar`）で pointer capture を保持し、`<svg>` へ `pointer-events: none; touch-action: none;` とハンドル上のタッチ抑止を組み合わせることで、操作領域外のページスクロールを維持したままタッチドラッグ中断を防止します。
- **レスポンシブ・アイコン・アクセシビリティ・テストハーネス**:
  - `1100px` 以上は 3 ペイン（左常設プリセットパネル `268px`／中央 Canvas＋トラック＋CSS 出力／右常設インスペクター `320px`）、`640〜1099px` は縦型＋設定 2 列＋末尾プリセットパネル、`640px` 未満（375px / 390px 対応）は上部 Canvas＋Stop トラック・下部 5 タブ（`Gradient` / `Stops` / `色` / `CSS` / `Presets`）で全タブが利用可能幅いっぱいへ揃い、オーバーレイなしにライブプレビューを見ながら色・プリセット編集でき、横スクロール 0 と 44px タップ領域・キーボード代替操作・ARIA 属性を確保します。
  - アイコンには公式 Vue パッケージ `@lucide/vue` を採用し、必要なアイコンのみ named import して Dark Studio / Graphite のトークン・`currentColor` へ統一します。
  - 本番 UI からは PoC 用の診断・`disabled` 確認ブロックを分離し、`import.meta.env.DEV` かつ `?harness=ui-foundation` 時のみ動的インポートされる開発限定ハーネス（本番バンドルからは完全除外）で `#18` UI 基盤の単体回帰テストを維持します。
- **プリセット管理・JSON Import/Export・`localStorage` 復旧・CSS インポート UI（`preset-schema.ts` / `builtin-presets.ts` / `preset-repository.ts` / `preset-transfer.ts` / `css-import.ts` / `usePresetState.ts`）**:
  - **データモデルと検証・往復上限**: 読み取り専用の静的内蔵カタログ（`BUILTIN_PRESETS` 7 件、全 6 種網羅・`builtin:*` ID）とユーザープリセット（`UserPreset`: `id` / `name` / `gradient` / `createdAt` / `updatedAt` / `favorite`）を分離管理します。新規保存・別名保存・複製・競合時の別 ID 追加では新規のプリセット ID（`preset-<uuid>`）を生成し、モデル内部 ID（`gradient.id` / `stop.id` / `hint.id`）は独立ディープクローン内でそのまま保持します。お気に入り切替時は更新日時ソートの安定性のため `updatedAt` を変更せず、上書き・名前変更で更新します。インポート時だけでなく全保存操作で件数上限（500 件）・Stop 数上限（256 件）・実際のエクスポート出力と同一整形形式（`formatPresetExportDocument()`）での `PresetExport` UTF-8 バイトサイズ上限（2 MiB）・`@gradator/core` `validateGradient()` を事前検証し、保存できたデータは必ず個別/全件エクスポート→再インポート可能であることを保証します（Core 警告のみなら暗黙正規化せず保持・表示）。
  - **エディタ統合と原子的読込・外部変更/削除保護**: `useGradientState.replaceGradient()` は既存状態や保留トランザクションに触れる前に `validateGradient()` で事前検証を行い、検証失敗時は既存モデル・選択・ジオメトリキャッシュ・保留トランザクションを完全に維持します。読込成功時のみ種別別ジオメトリキャッシュをモデルと整合させ、選択 Stop・カラー編集セッション（`UiColorEditorPanel.resetSession()`）を安全にリセットします。保存元ユーザープリセットのリンクは `loadedPreset` レコード全体の独立スナップショットで保持し、`isSameUserPresetRecord()` でお気に入り変更・同一タイムスタンプ更新・JSON インポート上書きを含む外部変更を検出し、再確認後の上書きでも排他ロック内で直前再検証します。削除確認ダイアログも表示時点の `UserPreset` 全体スナップショットを保持し、確定時に排他ロック内で最新レコードと照合して変化があれば削除を中止して再確認を求めます。他タブ等で編集中の保存元プリセットが削除された場合は、キャンバス内容を維持したまま保存元リンクを即座に解除して未保存状態へ移行し、同一 ID の再インポートによる意図しない再関連付けを防ぎます。
  - **`localStorage` 永続化・1 世代バックアップ・競合対策の制約**: 主キー `gradator2.presets`（`StoredPresetDocument` v1 + `revision`）と 1 世代バックアップ `gradator2.presets.backup` を使用し、保存時は候補全体を事前検証・シリアライズしてから直前の正常主データをバックアップへ書き込み、成功後に主キーを更新します。バックアップまたは主キー書込失敗時は成功扱いせず既存主データと UI 確定状態を維持します。主キー破損時だけでなく「主キー不在＋バックアップ存在」時も空初期化扱いせず復旧導線（明示確認付き復元・原文ダウンロード・明示初期化）を提示し、主キー・バックアップ双方の未知将来バージョン（`version > 1`、2 MiB 超の巨大データを含む）を通常の破損データとして誤分類せず自動書込・ダウングレード・初期化から保護します。`navigator.locks`（Web Locks API）対応環境では書込および復旧操作を `gradator2.presets.lock` で直列化し、ロック内での再読込＋原文スナップショット/`revision` 照合と `storage` / `visibilitychange` 監視を組み合わせて複数タブ競合を検出します。なお `localStorage` は複数キーにまたがるトランザクションを持たないため、`backup` 書込成功後に `primary` 書込が失敗した場合の 2 キー間原子性および Web Locks 非対応ブラウザでの完全同時書込時の微小な TOCTOU 窓は構造的制約として残ります（いずれも既存主データの破壊や誤った成功通知は行わないフォールバック設計としています）。
  - **CSS インポート UI**: `@gradator/css` の公開 API `parseGradient()` / `parseDeclaration()` のみを呼び出し、単一 Gradient 関数・単一 CSS 宣言を自動判定または明示モードで解析します。入力文字列と解析結果を同期紐付けすることで入力変更後の古い解析結果適用を防ぎ、エラー時は原文行・列と抜粋ハイライトを表示して保存・適用を無効化します。複数レイヤー・`var()`・`calc()`・未対応色空間（`oklch()` 等）・ルールセットは勝手に近似せず `UNSUPPORTED_SYNTAX` として拒否します。宣言の `property` / `!important` はプレビューメタ情報に表示するのみで `Gradient` モデル・プリセット JSON・エディタ CSS 出力には追加せず、その旨を UI とドキュメントに明示します。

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
- **共通テストフィクスチャ（テスト専用・非公開）**: Serializer 回帰テスト・Playwright の `CSS.supports` テスト・CSS Parser テストで再利用する代表ケース（全 6 種・error 0 / warning 0 のクリーンモデルと独立定義の期待 CSS）を `packages/css/test/fixtures/` に分離して管理します。各フィクスチャでは Serializer 固有の追加期待値（`legacy` 色形式・宣言出力）と共有基準 CSS（`canonicalCss`）を分離し、Parser 向けに ID 除外の構造一致（`structural-without-ids`）と意味的 round-trip（`semantic-only`）を明示区別します（詳細は [`packages/css/test/fixtures/README.md`](../packages/css/test/fixtures/README.md) を参照）。

## CSS Gradient Parser API

`@gradator/css` の Parser は、外部 CSS パーサーライブラリや DOM / CSSOM に依存しない Pure TypeScript の自前 Tokenizer / Parser として実装し、`@gradator/core` の既存データモデルと `validateGradient()` をそのまま利用します。

- `parseGradient(source, options?)`: 全 6 種（`linear` / `radial` / `conic` × `repeating`）の単一 CSS Gradient 関数文字列を `Gradient` モデルへ変換します。
- `parseDeclaration(source, options?)`: 単一の CSS 宣言文字列（安全な ASCII プロパティ名・ベンダープレフィックス・カスタムプロパティ `--*`、末尾 `;` 有無、`!important` 対応）を `{ property, gradient, important, warnings }` へ変換します（`!important` は `Gradient` モデルへ追加しません）。

設計方針:

- **責務分離と安全性ガード**: Tokenizer（`parse-tokenizer.ts`）・色（`parse-color.ts` / `parse-named-colors.ts`）・単位と `<position>`（`parse-position.ts`）・Stop/Hint と ID 生成（`parse-stops.ts`）・6 種 Gradient プレリュード（`parse-gradient-internal.ts`）・宣言外枠と公開エントリ（`parse.ts` / `parse-result.ts`）へ分離し、入力長・トークン数・括弧ネスト深度の上限ガードにより巨大入力・異常ネスト・malformed CSS に対する無限ループやスタックオーバーフローを防ぎます。
- **例外非送出の統一 Result 型と構造化診断**: Serializer と対称な `{ ok: true, ... } | { ok: false, errors, warnings }` を返します。Parser 固有診断には原文上の `span: { start, end }` を付与し、CSS として妥当だが未対応な構文（`UNSUPPORTED_SYNTAX`）と構文・値の不正（`SYNTAX_ERROR` / `INVALID_VALUE`）を明確に分離します。構築後は必ず `validateGradient()` を実行し、Core 由来のエラー時は失敗、警告のみの場合は Parser 警告と合わせて保持します。
- **仕様準拠とモデル非破壊の原則**:
  - `normalizeGradient()` を自動実行せず、元の数値・単位・Stop/Hint 順序・省略値・範囲外 Stop 位置・範囲外 Gradient 角度を維持します。
  - Double-position Color Stop（`red 0% 40%`）は同色の独立した 2 つの `ColorStop` へ展開します（単一エントリの Double-position も 2 Stop へ展開して `validateGradient()` を通します。単一位置・位置省略の単一 Color Stop は Core モデルの 2 Stop 制約により `UNSUPPORTED_SYNTAX` とします）。
  - CSS Images 4 / CSS Values 4 に従い、単位なし `0`（`<length>` → `0px`、Linear 方向および Conic `from`/Stop/Hint `<angle>` → `0deg`）と 1 値 `<position>`（省略軸の `center` 補完）、対角逆順（`to right top` → `'top right'`）を意味等価に変換します。`<position>` は CSS Values 4 の 1・2・4 値構文に限定し、`background-position` 固有の 3 値構文は拒否します。
  - CSS Color 4 に従い、`rgb()`/`rgba()` の R/G/B・全色関数の `alpha`・`hsl()`/`hsla()` の負の Saturation（`s < 0`）はクランプのうえ `COLOR_CHANNEL_CLAMPED` warning を発行します。一方、CSS Color 4 で parse-time クランプ対象外となる out-of-gamut HSL（`s > 100%`, `l < 0%`, `l > 100%`）は近似クランプを行わず `UNSUPPORTED_SYNTAX` で中止します。RGB 百分率は `(percent * 255) / 100` で 2 進小数誤差を回避し、HSL 色相は単位周期での先行折り返しにより微小数値精度とオーバーフロー耐性を確保します。
  - ID は既定で決定論的（`gradient-1`, `stop-1`, ..., `hint-1`, ...）に生成し、`options.generateId` によるカスタム生成関数の失敗・不正 ID・重複 ID も構造化エラーとして安全に処理します。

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
- **Docs (`apps/docs` / `@gradator/docs`)**:
  - **フレームワーク採用（Blume 2.3.x / MIT）**: Astro 7・Vite 8 ベースのため、ルートの Vite+ override（`@voidzero-dev/vite-plus-core@8.3.8001`）および npm Workspaces と非互換なく共存します。内部開発資料である `docs/` とは明確に分離し、公開ドキュメントサイト一式を `apps/docs/` に閉じ込めます。
  - **ビルド順序制御と無視設定**: `apps/docs/vite.config.ts` の `run.tasks.build` に `dependsOn: ['@gradator/core#build', '@gradator/css#build']` と `cache: false` を定義し、`vp run -r build` のクリーン並列ビルド時のレースを防止します。Blume が生成する隠しランタイム `apps/docs/.blume/` は `.gitignore` およびルート `vite.config.ts` の `lint.ignorePatterns` / `fmt.ignorePatterns` で除外しています。
  - **日英バイリンガル設計（`ja` 原本 / `en` 全ページ対応）**: `i18n.defaultLocale: 'ja'`・`fallbackLocale: null` により未翻訳フォールバックを禁止し、日英全 8 セクション（Getting Started / Editor Guide / Concepts / Guides / Examples / Playground / API Reference / Compatibility）を 1:1 のスラッグと見出しアンカー（`[#id]`）で管理します。検索には Blume 標準の Orama（日本語バイグラム対応・ロケールスコープ付き）を使用します。
  - **API Reference 自動生成と整合性検証**: TypeDoc 0.28.x が JS Compiler API（TypeScript 6.0.x 以下）を要求するため、ルートの `typescript@~7.0.2` に影響を与えないよう `apps/docs` の `devDependencies` にのみ `typedoc` と `typescript@^6.0.3` を隔離配置しています。`npm run docs:api:generate` で `packages/core/src/index.ts` と `packages/css/src/index.ts` から `apps/docs/content/_generated/api-*.md` と `apps/docs/src/generated/api-manifest.json` を決定論的に生成し、`npm run docs:api:verify` でビルド済み `.d.mts` との完全一致（漏れ 0・内部 API 混入 0・再生成差分 0）を CI 検証します。
  - **共有 TypeScript サンプル検証**: 全コードサンプルを `apps/docs/content/_examples/*.ts` に集約し、日英 MDX から Blume の `<include>` で直接参照します。`apps/docs/src/examples.test.ts`（Vitest）とルート `vp lint` により型・実行結果を継続検証します。
  - **インタラクティブデモ & Playground（Vue Islands）**: `@astrojs/vue` + `vue` による `islands/GradientPlayground.vue` / `islands/GradientParamDemo.vue` が実 `@gradator/core`・`@gradator/css` を直接呼び出します（ロジック複製・任意 JS/TS コード実行は行いません）。
  - **AI 向け静的出力と統合デプロイ境界**: 静的出力（`output: static`、既定 `base: /gradator2/docs`）により `llms.txt`・`llms-full.txt`・ページ別 `.md`/`.mdx`・静的 JSON API（`/api/docs/pages.json` 等）・`/openapi.json`・`agent-readability.json`・`skill.md`・`.well-known/*` をすべて `docs/` 配下の正本として生成します。Editor との相互リンクおよびビルド情報は共通設定（`scripts/lib/site-config.ts` / `scripts/lib/build-info.ts`）と Blume カスタムコンポーネント（`apps/docs/components.ts`＋`agents.markdownComponents`）から導出し、HTML と Markdown ミラー双方で URL 整合を保ちます。MCP サーバー・Ask AI・動的検索エンドポイント等のサーバー必須機能は対象外です。
- **GitHub Pages 統合デプロイ基盤（#20）**:
  - **単一統合成果物とビルド共有**: `scripts/build-pages.ts` が `@gradator/core`・`@gradator/css` を 1 回のみビルドして共有し、`apps/web`（ルート）と `apps/docs`（`docs/`）に共通 `404.html`（日英併記・HTTP 404 維持）・`build-info.json`（完全 SHA・`dirty` フラグ・パッケージ版・公開モード）・プロジェクトルート案内用 `llms.txt` を加えて `dist-pages/` へアトミックにステージングします。
  - **検証済み同一 artifact 再利用と Auto / Pinned 制御**: `.github/workflows/ci.yml` は `plan` → `ci` → `deploy-pages` の 3 ジョブ構成とし、`ci` で `npm run test:pages` まで検証した同一 `dist-pages/` を `actions/upload-pages-artifact@v5`（`include-hidden-files: true`）でそのまま渡して再ビルドを排除します。`master` 上の `.github/pages-publish.json` で `auto` / `pinned` を永続管理し（PR 時は信頼済み `origin/master` を基準に到達性を検証）、`scripts/lib/pages-contract.json` による #20 互換確認、旧ワークフロー互換の `concurrency`（`group: pages`, `cancel-in-progress: false`, `queue: max`）＋公開直前ゲート（実 artifact ID・実 `artifact.tar` 内 `build-info.json` SHA-256・厳格 `VERIFIED_DIRTY === "false"`・最新 `origin/master` 照合）による競合・改ざん防止、および `scripts/smoke-test-live-pages.ts` による公開後軽量 HTTP スモークテスト（SHA・ダイジェスト・公開モード照合／上限付きリトライ・自動ロールバックなし）を備えます（詳細は [`docs/deployment.md`](./deployment.md) 参照）。
  - **Editor 相互導線・ビルド情報 UI**: `apps/web` の `EditorHeader.vue` に Reka UI Stable `DropdownMenu`（`UiDropdownMenu.vue`）を用いた Docs ボタン＋ヘルプメニュー（Documentation / Editor Guide / API Reference / Playground / GitHub Repository・新規タブ開き・モバイル省スペース表示）および `EditorFooter.vue` を備え、`build-info.json` と同一のビルド情報を表示します。
- **テスト / 品質管理**:
  - Unit Test: Vitest 5.x（`packages/*` / `apps/*` / `scripts/*`）
  - E2E Test: Playwright（`apps/web`・統合 Pages サブパス＆ルート `/` 互換・独立 `apps/docs` サブパス）
  - Lint / Type Check: Oxlint
  - Format: Oxfmt
  - Docs Audit: `blume validate --strict`, `blume audit`, `docs:api:verify`, `verify-docs-artifact.ts`, `verify-pages-artifact.ts`

### パッケージ間の依存方向

```text
@gradator/core
      ↑
@gradator/css

@gradator/core ─┬─ apps/web
                └─ apps/docs
@gradator/css ──┘
```

`@gradator/core` が `@gradator/css` や Vue / Blume に依存する逆方向の依存は作成しません。
