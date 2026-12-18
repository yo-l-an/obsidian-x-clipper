# X Clipper

X（Twitter）のポストをObsidianのノートとして保存するプラグインです。画像・動画をローカル保存するか、それぞれ個別に指定できます。[English](README.md)

このリポジトリは [RyotaUnzai/x-clipper](https://github.com/RyotaUnzai/x-clipper) のフォークです。元のプロジェクトからの変更点は英語版READMEの「Changes from the original project」にまとめています。

![](./assets/post_page.png)

リボンのXアイコンまたはコマンドパレットの **Clip post** からURLを入力し、必要ならタグと保存後に開く設定を指定します。保存に失敗しても入力内容を保持します。保存中にダイアログを閉じても処理は継続します。保存済みのポストをもう一度保存すると、ノートを更新するかスキップするかを確認します。更新するとノートの内容と画像・動画を最新の状態に置き換えます（ファイル名も新しく保存する場合と同じ名前に変わり、ノートへのリンクはObsidianが更新します。タグは保持されます。ノートへの手動の編集は失われます）。まとめて保存する場合は1回だけ確認します。ダイアログの **Clip whole thread** をオンにすると、作者のスレッド全体を1つのノートに保存します（スレッドのどの投稿からでも可）。著者ブロックは1回だけ表示し、各投稿は中央の点で区切ります。2番目以降の投稿の引用ポストも、それぞれ独自のノートとして保存します。他の人の返信は含まれません。既定値は設定の **Clip whole threads** で変更できます。複数のポストをまとめて保存するには、1行に1つずつリンクを入力します（Ctrl/Cmd+Enterで保存）。保存できなかったリンクはダイアログに残ります。まとめて保存する場合は、先にすべてのポストを取得してから、t.coリンクの展開を合計数とともに1回だけ確認します。

Xの記事（Articles）は全文を保存します。X同様、ノートの先頭にカバー画像（`[article_cover]`）と記事タイトル、その後に著者と本文を表示します。画像・動画は記事中の位置に配置し、ノートのタイトルは記事タイトル全文、`type` プロパティは `article`（通常のポストは `post`）になります。`x.com/<user>/article/…` のリンクも使えます。`x.com/i/article/…` 形式は検索できないため、記事を公開したポストのリンクを使ってください。見出し・リスト・引用・リンク・太字／斜体・コード・LaTeX・埋め込みポストをMarkdownに変換し、記事タイトルをノートのタイトルに使います。カバー画像と本文中の画像・動画は通常のメディアとして扱います。

公開ポストのデータ取得にはFxTwitterを使い、利用できない場合はvxTwitterへ切り替えます。Xの認証情報やAPIキーは不要ですが、取得対象のポスト識別情報はこれらの外部サービスへ送られます。非公開・削除済みなどのポストは取得できない場合があります。

新しいファイル名はポストIDを含みます。同じポストを再保存した場合は既存ノートと手編集を保持し、画像・動画を再取得しません。旧ノートもpost_urlプロパティから同じIDを確認できれば利用します。既存のノート・添付ファイルの一括変更や名前変更は行いません。

### 他のアプリから保存

`obsidian://x-clipper?url=<エンコード済みポストURL>` を開くと、ダイアログなしで保存します（Androidの共有メニュー自動化やiOSショートカット向け）。`text`（URLを含む共有テキスト）、`tags`（スペースまたはカンマ区切り）、`open`（`true`／`false`で保存後に開くかを上書き）も指定できます。

## インストールと更新

Obsidian **1.7.2以降**が必要です。1.13.0以降ではObsidianの設定検索から各項目を探せます。それ以前の対応バージョンでは、従来の設定画面から同じ項目を設定できます。

Community pluginsからインストールするか、リリースのmain.js、manifest.json、styles.cssを `.obsidian/plugins/x-clipper/` に配置して有効にしてください。起動中にファイルを更新した場合は、プラグインを無効化して再度有効化するか、Obsidianを再起動します。

## 設定

| 設定 | 初期値 | 動作 |
|---|---|---|
| Posts folder | X Posts | Vault内の相対フォルダ。空欄ならルート。入力欄からフォーカスが外れた時点で保存。 |
| Copy note link to clipboard | On | 保存先を含むノートリンクをコピー。コピー失敗でもノート保存は成功。 |
| Open saved note after saving | Off | 保存ごとの指定も可能。 |
| Download images | On | 画像を保存。 |
| Download videos | On | 動画を保存。画像とは独立。 |
| Media when downloading is disabled | Keep URL links | URLリンク、省略、リモート画像／動画リンクから選択。 |
| Tags from hashtags | Off | ポストのハッシュタグをノートの `tags` に追加します。オフ（初期値）の場合は本文に残るだけです（クリップ時に入力したタグは追加されます）。 |
| Save quoted posts as notes | On | 引用ポストを `{Posts folder}/quoted/` に独立したノートとして保存し（メディアは `quoted/attachments/`）、元のノートに埋め込み表示します。オフの場合はノート内のカード表示。引用済みのポストをクリップすると、リンクを新しいノートに付け替え、引用用のコピーをゴミ箱に移します。 |
| Saved date format | YYYY-MM-DD HH:mm | `[saved_display]` と Saved 行の表示形式（Moment.js形式）。日本語表示にする場合は `YYYY年M月D日 HH:mm` などを指定。 |
| Expand remaining t.co links | Ask each time | リンクは通常すでに元のURLで保存されます。一部がt.co短縮リンクのまま残った場合（バックアップの取得元を使った長いポストの末尾など）に、元のURLを調べるか（毎回確認／常に／しない）。 |
| Note template | Default | 専用の左右2ペイン編集画面を開き、ライブプレビューで確認して保存。 |

メディアは `{Posts folder}/attachments/` に直列保存します。無効にした種類については媒体のHTTP取得、ファイル保存、添付フォルダ作成を行いません。ポスト情報を得るAPI通信は必要です。設定を変えても既存メディアは削除しません。プラグイン設定を端末間で同期する場合、この設定も他端末に適用される可能性があります。

URLリンク方式ではクリックするまでメディアを取得しません。リモート方式は画像を閲覧時に取得するため、通信量・メモリ・アプリのキャッシュを使う場合があります。動画はこの方式でも通常リンクです。元URLが利用できなくなる可能性があり、オフライン保存の代わりにはなりません。

自動取得はHTTPSのtwimg.com配信ホストに限定し、応答のContent-Typeも検証します。取得失敗時も本文を保存し、安全な元URLがある場合は失敗を示すリンクを残します。ローカル参照は保存成功ファイルだけです。ノート書き込みに失敗した場合は、Obsidianの削除設定に従い、今回新規作成した添付ファイルと空フォルダだけを安全な範囲で回収します。回収に失敗した場合は通知し、強制的な完全削除には切り替えません。

## ノートとテンプレート

デフォルトのノート本文はポストのみで、Xと同じ見た目です：**アイコン・名前・@ユーザー名 → 返信先 → 記事タイトル（記事のみ） → 本文 → 画像・動画 → 投票 → 引用ポスト（メディア含む） → コミュニティノート**。タイトル見出し（ファイル名がタイトル）やAuthor／Saved／元ポストへのリンク行はありません。技術的な情報はすべてProperties（Frontmatter）に保存し、並べ替え・絞り込みに使えます：tags、type、author_handle、author_url、post_url、date_posted、date_saved（ローカル時刻の日時プロパティ。種類を「日付と時刻」に設定します）、image_count、video_count、thread_count（スレッドの投稿数）、quoted_post_url、reply_to、cover（記事のカバー画像、なければ最初の画像、なければ最初の動画のサムネイル、なければ引用ポストのカバー）。値のないプロパティは省略します。

Propertiesの正本はObsidianの仕様に従ってファイル先頭のYAMLへ保存します。上部の標準Properties UIを隠したい場合は、Obsidian側のProperties in documentをHiddenにしてください。プラグインはその全体設定を変更しません。`[properties]` 変数は独自テンプレート向けに残していますが、デフォルトでは使いません。既存ノートの本文は書き換えません。

設定の **Open template editor**、またはコマンドパレットの **X Clipper: Edit note template** から編集画面を開きます。デスクトップでは独立したObsidianウィンドウを開き、すでに開いていればそのウィンドウを表示します。モバイルや別ウィンドウ非対応環境では大きなダイアログを使います。狭い画面では上下配置になります。

左にMarkdown本文とYAML、右にライブプレビューを表示します。入力後の短い待ち時間で自動更新し、**Rendered note** と **Markdown source** を切り替えられます。サンプルは1種類で、画像・動画に共通の横長・縦長プレースホルダーを表示します。連続するメディアは比較しやすいように横に並べ、指定サイズと既知の縦横比を反映します。HTMLは文字列として表示し、ソース表示では保存されるMarkdownをそのまま確認できます。プレビュー用ノートや添付ファイルは作成しません。Frontmatterはプレビュー上部の折りたたみ欄で確認できます。

編集すると自動的にカスタムテンプレートになります。**Save template** で適用し、保存に成功したら編集ウィンドウを閉じます。不正な下書きや保存失敗時はエラーを表示し、入力内容とウィンドウを保持します。下部のボタンは左からClose、Reset draft to default、Save templateの順です。**Reset draft to default** は下書きだけを戻すため、適用するにはSave templateを押してください。閉じると未保存の編集は破棄します。メディア設定・タグ履歴は変更しません。保存済みテンプレートが不正な場合は元文字列を保持し、通知してデフォルトで保存します。1.1.0／1.1.1の未編集テンプレートは角カッコ形式に更新し、旧Properties末尾も除去します。それ以外の独自テンプレートは保持します。

編集画面の **Available variables** に全変数を分類・説明付きで表示します。選ぶとカーソル位置に挿入し、YAML欄にフォーカスがある場合は `name: "[name]"` の行として追加します（既存のプロパティは追加しません）。

ノートのタイトル（ファイル名）は編集画面上部の **Note title** で設定します。初期値 `[post_text:80]` は本文の先頭80文字で、長い場合は末尾に `…` を付けます（リンクは除外、記事は記事タイトル）。`[変数名:N]` で任意の変数をN文字に短縮できます。YAMLに `post_url` がない場合はファイル名に ` (ポストID)` を付加します。

テンプレート編集画面の **Labels** 欄で、タイトル（初期値 `Post by [author_name]`）、記事タイトル、Author／Original Tweet／View on X／Saved の各ラベル、メディアリンク名（Image／Video）、ダウンロード失敗の注記を変更できます。ラベルを空にすると `**ラベル:**` 部分を省略します。

本文で使える構文は `[変数名]` と `[if 変数名]...[/if]` です。ifの入れ子、else、ループ、式、JavaScript実行には対応しません。Markdown内の `\[title]` は変数にせず、そのまま表示します。登録した角カッコ名だけを変数として扱い、通常のMarkdownリンク、参照リンクのラベル、`[[内部リンク]]`、無関係なラベルは保持します。従来の `{{変数名}}` と `{{#if 変数名}}...{{/if}}` も使用でき、既存の独自テンプレートを引き続き利用できます。投稿データ内のカッコやテンプレート風文字列は再評価しません。文字列はMarkdown表示用にエスケープし、改行を保持します。不正な条件式と不明な従来形式の変数はエラーです。空文字と空配列はifで非表示となり、YAMLの0とfalseは保持します。

例えば本文を次のように短くできます。

```markdown
# [title]

[tags_inline]

[media]

[post_text]

[original_line]
```

YAMLは別エディターに、区切りの `---` を含めず記述します。

```yaml
author: "[author_name]"
author_url: "[author_url]"
post_url: "[post_url]"
date_saved: "[date_saved]"
tags: "[tags]"
category: research
reviewed: false
rating: 0
```

`tags: "[tags]"` は完成ノートでは配列になります。先にテンプレートをYAMLとして解析し、値全体が変数なら元の型で置換してからObsidianのYAML APIで出力します。著者名の引用符・改行がYAML構造へ混入することを防ぎます。接頭辞等を含む文字列にはスカラー変数だけを使えます。欠損した任意変数だけのプロパティは省略し、固定の空配列は残します。YAML欄が空ならFrontmatterなしです。削除した既定プロパティを自動で追加し直すことはありません。

プロパティ名は引用符なしで記述し、値は文字列・有限数・真偽値・nullとその一次元配列に限定します。固定の日付は引用符で囲んでください。ネスト、重複キー、複数YAML文書、アンカー、エイリアス、明示タグ、キー内の変数には対応しません。tagsプロパティは有効なObsidianタグの文字列配列にします。

| 変数 | 内容 |
|---|---|
| title、post_text | 生成タイトル（記事では記事タイトル）、投稿本文（記事では全文Markdown）。 |
| post_id、post_url | 文字列のID、正規化した元投稿URL。 |
| author_name、author_screen_name、author_url | 著者名、ハンドル、URL。 |
| tags、manual_tags、auto_tags | #なしの結合・手入力・自動抽出タグ配列。 |
| image_urls、video_urls | 元メディアURL配列。 |
| image_paths、video_paths | 保存成功ファイルのVault相対パス配列。 |
| image_count、video_count | ダウンロードしないものも含む元の件数（スレッド全体）。 |
| thread、thread_count | スレッドの2番目以降の投稿（中央の点で区切る、本文のみ）、スレッドの投稿数。 |
| downloaded_media_count | 保存成功件数。 |
| date_saved、saved_display | 保存時刻のISO形式、Saved date formatによる表示。 |
| date_posted、posted_display | 投稿日時のISO形式と表示（同じ形式）。 |
| likes、reposts、replies、quotes、bookmarks、views | 保存時点の反応数（数値）。一部はFxTwitterのみ。 |
| lang | Xが判定した言語コード。 |
| reply_to、reply_to_url | 返信先のユーザー名とURL。 |
| quote_url、quote_author_name、quote_author_screen_name、quote_text | 引用ポスト。 |
| quote_note | 引用ポストのノートへのリンク。 |
| community_note | コミュニティノート本文。 |
| author_avatar_url、author_description、author_followers | 著者のアイコンURL、自己紹介、フォロワー数。 |
| tags_inline | #付きの本文表示タグ。 |
| media、images、videos | 取得設定・結果を反映した表示。 |
| image_links、video_links | 明示的な元URLリンク。omit設定でも出力します。 |
| author_line、original_line、saved_line、posted_line、reply_line | ラベル付きの表示行。 |
| quote_block、community_note_block、stats_line | 引用（引用ポストのノートの埋め込み、またはX風カード）、コミュニティノート（`[!note]`コールアウト）、反応数（Stats format）。 |
| properties | 最終Frontmatterの静的要約表。 |

YAMLではデータ変数を使い、本文用の表示変数は使用できません。本文に配列を直接置かず、tags_inlineやmedia等を使ってください。テンプレートがダウンロードを発生させることはありません。取得を有効にしたままメディア・パス変数を削除すると未参照の添付が生じるため、保存時に案内を表示します。不要なら取得設定も無効にします。

タグ候補は使用頻度を基に表示し、前回の手動タグは空の選択も含めて記憶します。入力欄と候補ボタンは同期します。日本語等のUnicode、ハイフン、art/riggingのような階層タグに対応し、数字だけのタグは無効です。

## 画像・動画の表示サイズ

本文テンプレートのメディア変数にサイズを指定できます。

```markdown
[media landscape=640 portrait=x640]
```

画像・動画で同じサイズ指定を共有します。この例では、どちらも横長なら幅640px、縦長なら高さ640pxで表示し、元の混在順を保ちます。縦横比を維持し、ノートの表示幅が狭い場合は収まる幅まで縮小します。表示だけを変更する機能で、ダウンロードしたファイルの解像度・画質・容量は変更しません。

| 指定値 | 動作 |
|---|---|
| `640` | 幅640px。高さは縦横比に応じて決まります。 |
| `x640` | 高さ640px。元の寸法から幅を計算します。 |
| `640x480` | 幅640px・高さ480pxの枠内に収め、引き伸ばしや切り抜きをしません。 |

`landscape` は横長、`portrait` は縦長、`square` は正方形、`size` は共通の予備指定です。正方形はsquare、landscape、sizeの順に適用できる指定を探します。APIから有効な幅と高さを取得できない場合はsizeだけを使い、幅は指定できますが高さだけの指定は適用できません。`[media size=480 landscape=640 portrait=x640]` のように予備の幅を指定できます。数値は1〜10,000の整数で、px・%は付けません。オプションはスペースで区切り、=の前後に空白を入れません。不正値・重複指定はエラーになります。

既存の `[images]`、`[videos]` や種類別の指定も引き続き使えます。共通サイズにする場合は上の `[media]` を使い、種類別に上書きする場合は次のように指定します。

```markdown
[media image_landscape=640 image_portrait=x640 video_landscape=800 video_portrait=x600]
```

共通指定sizeやlandscape等に加え、image_size、video_size、image_square、video_squareも使えます。種類別の向き指定、共通の向き指定、予備のsizeの順に優先します。サイズはその変数だけに適用するため、別の箇所で `[images size=200]` とすることもできます。従来形式の `{{images landscape=640 portrait=x640}}` も使用できます。

ローカルファイルは通常のObsidian埋め込みに幅指定を付けて保存します。例は `![[X Posts/attachments/post_123_image_1.jpg|640]]` です。動画の幅補正にはX Clipperを有効にしておく必要があり、閲覧モード・ライブプレビュー・別ウィンドウを対象とします。リモート画像にもサイズを指定できますが、リモート動画と取得失敗URLはリンクのままです。取得無効化・省略設定は維持し、単なる `[media]` の出力は変更しません。既存ノートは書き換えず、今後生成するノートに適用します。

編集画面は1つのサンプルノートで、画像・動画に共通の横長・縦長カードを表示します。メディアを取得せずに指定幅と既知の縦横比を確認でき、Markdown sourceでは実際の埋め込み記法を確認できます。変数ヘルプにも共通サイズの指定例を載せています。

## 開発・検証

開発環境にはNode.js 20.19以降、22.13以降、または24以降が必要です。`npm ci`、`npm test`、`npm run lint`、`npm run build` を使用します。テストはObsidian APIの代替実装を使ってメモリ上で実行し、Xへの接続、ノート作成、ユーザー設定変更は行いません。新しい実行時依存は追加していません。lintは型情報付きの公式 `eslint-plugin-obsidianmd` 推奨ルールで検査し、エラーだけでなく警告が残っている場合も失敗します。lintは読み取り専用で、自動修正は明示的に `npm run lint:fix` を使います。buildはmain.jsと展開済みReleaseディレクトリを生成し、ZIPは生成しません。

API形式、YAMLの型・検証、メディア設定の全組み合わせ、既存ノートの保護、FileManagerを使った失敗時の回収、設定移行、クリップボード失敗、タグUI状態を自動検証します。互換性テストでは、副作用のない設定検索用データ生成、新旧設定画面で共通の保存処理、編集ペインの保持、ウィンドウタイマーの停止、Unicodeタグと制御文字も確認します。Obsidian本体、最低対応版、iOS・Androidのメモリ制約、リモート表示は実機確認が別途必要です。

参照：[FxTwitter](https://github.com/FxEmbed/FxEmbed/wiki/Status-Fetch-API)、[vxTwitter](https://github.com/dylanpdx/BetterTwitFix/blob/main/api.md)。
