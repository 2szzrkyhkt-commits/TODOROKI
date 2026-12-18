# 日本法の条文索引（端末内検証用）

Python 3.12 標準機能のみを使う。既存の収集と履歴を変更しない。管理者が取得権限と真正性を確認した同じ版の保存データを、公開領域・Git管理外の所有者専用ディレクトリに置く。資料・計算式・検索出力は公開しない。接続先・秘密・取得元URLの設定は不要。

| 読み取り側のファイル | 既存の保存キーと用途 |
| --- | --- |
| revision.json | `revision:<版ID>` のJSON |
| raw.xml | `raw:<版ID>` の元バイト列（UTF-8、24 MiBまで、改行変更不可） |
| history.json | 指定日検索時のみ `history:index:<法令ID>` のJSON |
| rules.json | 任意の確認メモ。下記の配列形式 |

リポジトリ直下で実行する。別の版を登録する際は入力の組を取り替え、同じ作業用DBへ追記する。DBは新規に用意し、実資料とテストを分ける。

```sh
umask 077
D="$HOME/.todoroki-tax"
mkdir -p "$D"
python3 -m unittest discover -s tools/tax -p test_jp_law.py
python3 tools/tax/jp_law.py "$D/jp.sqlite" import "$D/revision.json" "$D/raw.xml"
python3 tools/tax/jp_law.py "$D/jp.sqlite" search '定義' --section main --number 1
python3 tools/tax/jp_law.py "$D/jp.sqlite" search --offset 25
python3 tools/tax/jp_law.py "$D/jp.sqlite" search --date "$DAY" --history "$D/history.json"
python3 tools/tax/jp_law.py "$D/jp.sqlite" annotate "$OLD" "$D/rules.json"
python3 tools/tax/jp_law.py "$D/jp.sqlite" diff "$OLD" "$NEW"
```

DAYは日本時間の年月日（YYYY-MM-DD）、OLDとNEWは索引にある同一法令の版ID。比較方向は入力順。検索は1回25件で、版指定なしなら旧版・未施行を含む。本文・法令名・法令番号・メモの税目、地域、関連条文を文字列で照合する。版を限定する場合は `--revision` を使う。指定日との併用不可。

## 検証範囲

- 取込時に収集側のバイト数、SHA-256、版ID、法令ID、題名、法令番号、改正の公布日と施行日、状態の整合を調べる。出典の照合には原本キーとハッシュを使う。取得元URLは元の私有記録に残す。資料の同一性の確認と法的な検証を区別する。XMLスキーマ全体の適合や官報原本との一致は未検証。
- 本則と附則ごとに独立した条または条建てでない段落を登録。条の枝番はXMLの Num を維持し、段落のキーは P1 等。附則は出現順と改正法番号を併記。引用の入れ子は親の本文に含める。抄録・非表示等の属性は flags に保持。重複番号と同一版の競合は全体を保留。検索用の連結テキストでは表の配置等を復元できない。別表、様式、目次等の独立索引は対象外。件数は条文収録率に直接使用しない。
- 指定日検索では保存済み履歴の全候補を見て、対象の版が欠けていれば過去の版に戻らない。基準日超過、施行日不明、同日候補、未施行、廃止・停止、指定版の履歴本文照合失敗等は保留。履歴の本文照合は既存処理が対象にした版だけに存在する。元の履歴一覧そのものの再取得・再ハッシュは行わない。指定日は条文版の選択だけに用いる。個別の適用、遡及、年分、課税期間、経過措置の判定は行わない。保留時は終了コード2。日付を外した検索は資料調査専用。
- 新旧で条番号ごとのXML差分を検出。条名・番号を除く内容が同一区分で一対一で一致した場合だけ繰下げ等の候補を出す。書式変更や附則の挿入でも差が出る。変更箇所に結び付いたメモは再点検一覧へ送る。法的同一性、関連計算や教材の網羅的な影響は未判定。

## 適用メモ

```json
[{"section":"main","number":"1","jurisdiction":"模擬地域","tax":"模擬税","conditions":"調査中","checked_at":"2020-05-03","evidence":"模擬記録1","verification":"pending"}]
```

対象版の区分・番号と、確認日・証拠ID・確認区分を必須とする。任意の taxpayer、rate、base、formula、deduction、exceptions、related は文字列。式を実行する機能はない。applies_from は適用開始日、applies_until は適用終了の翌日。未確認は省略し、施行日から補完しない。reviewed は担当者が適用開始日・地域・税目・条件を確認した旨の自己申告であり、独立監査の合格には数えない。証拠IDを変えて追記し、競合があれば両方を比較する。指定日検索でもメモを自動選別しない。

## 非公開の進捗集計

既存の管理者用読取権限で対象時点のキーを全ページ取得し、実資料はGit外に置く。途中失敗や取得途中の更新で整合しなければ基準を進めない。次の形のJSONを jp_progress.py に渡す。前回と同じ取得条件で比較する。

|項目|入力|
|---|---|
|as_of, catalog_at|確認時刻、既存の公開索引の更新時刻。時差を含むISO形式|
|complete_listing, blocked, limited|必要な一覧走査の完了、国税庁の停止、発見上限の有無を真偽値で記録。最初の値は日本全体の収録完了を意味しない|
|revisions, raw, laws|revision、raw、law の各接頭辞を除いた識別子配列|
|histories, records, bodies|history の index、record、body に続く識別子配列|
|known, pending|国税庁の既知候補、待機中の取得先をそれぞれ内部でSHA-256に変換した配列。取得先の文字列は渡さない|
|pages, originals|国税庁のpageとrawの資料ID配列。原本の版が複数なら資料IDで集約|
|conflicts|公開索引の旧現行表示が publicMetadata で保留になった法令IDの重複なし配列|
|catalog_laws, circular_pages, answer_pages|公開索引の版数、通達・回答分類のページ数|
|verified|確認済みの範囲だけ count、total、basis を含む辞書。母集団が不明なら total は null。初回は空辞書でよい。basis は当該証拠台帳の内部識別子。国内合計の分母には公的資料で同定した目録と対象期間の照合が必要。部分試験では検査集合の識別子を用い範囲を明示する。欠落資料数は国税庁の既知候補と保存済みIDの差を自動算出|

```sh
umask 077
python3 tools/tax/jp_progress.py "$D/current.json" --previous "$D/previous.json" > "$D/tax-progress.json"
```

初回は --previous を省略。出力に失敗したファイルは破棄し、成功時のみTACSの専用入力に渡す。資料IDの一致は本文・法的適合の確認に代用できない。分母や証拠の真正性は独立監査対象。合計の完成率を算出せず、承認・自動公開・海外移行は行わない。
