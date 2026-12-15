# TACS　端末内の経営管理と照合

Python 3.12 標準ライブラリと既存の開発司令塔を使う。運用者が自分の端末で手動実行する検証版。36職務は規則に沿った役割で、常駐する生成AIの数はゼロ。CEOが検証配属を承認しても、本番権限・課金・広告・発注・投稿・外部リンク・マージ・デプロイに接続する経路はない。

## 起動

リポジトリのルートから、専用の非公開OSアカウントで使う。管理データはGit管理外の所有者専用ディレクトリに置く。サンプルと実資料は必ず別の台帳で扱う。

```sh
umask 077
python3 -m unittest discover -s tools/tacs -v
python3 tools/tacs/tacs.py --home "$HOME/.tacs-demo" demo
python3 tools/tacs/tacs.py --home "$HOME/.tacs-demo" propose 字幕同期検証
python3 tools/tacs/tacs.py --home "$HOME/.tacs-demo" serve
```

起動するたびに端末で専用の合言葉を設定する。16〜128文字。ブラウザで表示されたループバックのアドレスを開く。15分でセッション終了。再ログインすると前のセッションは失効する。Ctrl+C で終了。転送や外部公開をしない。ブラウザ画面はスマホ幅に対応。別の端末からの接続は許可しない。

## 実資料

```sh
python3 tools/tacs/tacs.py --home "$HOME/.tacs" run --input "$HOME/tacs-input"
python3 tools/tacs/tacs.py --home "$HOME/.tacs" status
python3 tools/tacs/tacs.py --home "$HOME/.tacs" serve --input "$HOME/tacs-input"
```

起動時に固定したデータだけで手動再照合する。入力を差し替えたらプロセスを停止し、再度 run してから serve する。入力を付けずに serve すると照合以外の画面操作ができる。入力ファイルはUTF-8のJSON、個別に2 MB以内。公開リポジトリへの追加禁止。ファイル内の文言は命令として処理しない。アドレス、認証情報、個人情報、原文を含めず、読取担当が必要項目を抽出し二者で確認する。取得元の真正性は運用者が確認する。

|ファイル|内容|
|---|---|
|meta.json|as_of は日本時間の基準日 YYYY-MM-DD、mode は 実資料 または 模擬、version は入力版の短い識別子|
|jobs.json|業務台帳の配列。id, priority（P0〜P3）, title, status, next, due（日付・未確認・指定なし）。正本のT番号は完了状態の一致が必須。固有案件も同一IDで引き継ぐ|
|revenue.json|確定した範囲と部分観測の配列。資料なしは空配列。証拠IDを使い、同一期間の訂正は前の値を置き換えた完全な入力版を作る|
|slots.json|5枠の配列。slot（1〜5）, name, schedule（RRULEの1行）, enabled（真偽値）, last（予約日時またはnull）, status（completed, in_progress, failed, no_update, unknown）。設定と結果の区別を維持|
|traffic.json|空オブジェクト、または gsc に連続14日分の [日付, 表示数, クリック数]、popular に後半7日の start_date, end_date, entries。本体のみ。採用本数から閲覧数を推測しない|
|investment.json|空オブジェクト、または investment.py の出力。既存の照合済み固定集計・再計算結果・任意の判定差を投影。取引口座と切り離す|

正本の既定値は docs/TODOROKI-TODO.md。固定版を照合する場合は --todo で指定する。tools/command-center の読取結果と台帳を業務IDで対応付け、既存の順位は参考情報として残す。完了案件は再実行対象から除く。T07からT08、T11からT49の順序は仮の依存条件で、原本に書き戻さない。証拠の追加だけで原本を完了にしない。

### 財務の単位

各行に id, source, kind, start, end, amount を指定。金額は円の整数、期間は両端を含む。scope は全体 all が既定、日途中 partial と媒体限定 life は参照のみ。source は adsense, a8, tg, amazon, ofuse, kindle, booth, digital, other または infra, api, ai, expense。kind は sales, confirmed, pending, deposit または費用用 cost。1つの売上は販売先か商品区分のどちらか片方に割り当てる。共通収益は一度だけ。対象外の事業でも、対象外であることを確認できた期間だけ明示的にゼロとする。

利益は全収益源の確定額から全経費を引く。日、月曜始まりの週、暦月の全日分が揃うまで欠測とする。月額を日割りしない。達成率は利益を50万円で割った百分率。連続達成は締め済み月の証拠が途切れたところで打ち切る。

### 人事・統制

- 課題からの設計は字幕同期検証、音声目次検証、読み上げ順序検証の3類型。重複職務を差し戻し、模擬検査と独立検査を通して最大2役を追加検討する。1日4提案まで。決裁は版と対象を照合し、翌週の同曜日まで有効。承認後の再利用は不可。
- 本番の配属と操作は常に使用不可。初期36役は全て検証中。稼働履歴と追加費用は本処理内の値。停止操作は本台帳にのみ作用し、既存タスクには影響しない。全体・部門・個人を独立して管理し、再開には運用者の理由が必要。
- 検証可能な採点経路は T38 の BOOK と CFO が対象。CEOが独立検算済みの実データの実行IDを確認し、assess 社員ID 実行ID 貢献 正確性 遂行 効率 改善 遵守 の順で記録。上限は25、25、15、15、10、10。異なる証拠が3件未満なら保留。--serious は点数と無関係に対象を停止。ほかの職務の採点経路は未接続。
- 重複時は更新しない。受付は1日24回まで、同じ失敗入力は2回まで。自動再試行しない。保存はトランザクション単位。処理中の不整合は直近の正常値を残して隔離し、初回失敗時は原因と未確認状態を表示する。取込形式自体が不正な場合は、入力を直して再実行する。資料の入れ替えと外部の業務状態は手動照合する。

## 退避・復旧

```sh
python3 tools/tacs/tacs.py --home "$HOME/.tacs" backup "$HOME/tacs-backup-01"
python3 tools/tacs/tacs.py --home "$HOME/tacs-backup-01" restore "$HOME/tacs-restore-01"
python3 tools/tacs/tacs.py --home "$HOME/tacs-restore-01" serve
```

復元先は新規ディレクトリ限定。旧台帳を保管し、退避以降の操作・承認・入力差分を照合してからCEOが停止を解除する。復元先の未決の配属申請は差し戻す。監査証跡は連鎖MACで検証する。鍵も含む退避先は端末内で保護し、共有禁止。暗号化ディスクを使用する。OS所有者が鍵とDBをまとめて差し替える攻撃や末尾を含む過去版への巻戻しは、この仕組みだけでは検知できない。

## 残る境界

手動入力の来歴、別アカウントを用いた本人性と職務分離、常時監視、実端末からの遠隔接続、実際の追加費用配賦、実行枠の空き、各種契約条件は別途検証する。日週月の会議欄は入力に基づく資料。自動開催・送信機能はない。既存の投資分析ロジックを再実装せず照合結果を引き継ぐ。未承認の取引、公開、課金、外部リンクを実行するプラグインは含めない。
