"""Reconcile private, URL-free KV inventories. No network, automatic approval or publication."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re

LABELS = dict(taxes='税目', laws='法令', articles='条文', circulars='通達', ordinances='自治体条例',
              past_laws='過去法令', calculations='計算機能', reliefs='控除・特例', tests='テスト',
              audits='独立監査', defects='未解決不具合', missing='未取得資料')
REV = r'[A-Z0-9]{15}_[0-9]{8}_[A-Z0-9]{15}'
LAW = r'[A-Z0-9]{15}'
HASH = r'[0-9a-f]{64}'
SETS = dict(revisions=REV, raw=REV, laws=LAW, histories=LAW, records=REV, bodies=REV,
            known=HASH, pending=HASH, pages=HASH, originals=HASH, conflicts=LAW)
NAMES = dict(revisions='法令の保存版', raw='法令原本キー', laws='候補法令ID', histories='改正履歴索引',
             records='履歴の版記録', bodies='履歴の本文キー', known='国税庁の既知候補',
             pending='国税庁の待機', pages='国税庁の保存ページ', originals='国税庁の原本がある資料',
             conflicts='現行表示に矛盾のある法令')
TIMESTAMP = r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00|\+09:00)'


def require(condition):
    if not condition:
        raise ValueError('入力の型、版、重複、時刻、取得範囲を確認してください')


def count(n):
    require(type(n) is int and 0 <= n < 2**53)
    return n


def validate(data):
    require(type(data) is dict and set(data) == set(SETS) | {
        'as_of', 'catalog_at', 'catalog_laws', 'circular_pages', 'answer_pages',
        'blocked', 'limited', 'verified', 'complete_listing'})
    require(data['complete_listing'] is True)
    for name in ('as_of', 'catalog_at'):
        require(type(data[name]) is str and re.fullmatch(TIMESTAMP, data[name]))
    when = datetime.fromisoformat(data['as_of'])
    require(datetime.fromisoformat(data['catalog_at']) <= when <= datetime.now(timezone.utc))
    require(type(data['blocked']) is bool and type(data['limited']) is bool)
    sets = {}
    for name, pattern in SETS.items():
        items = data[name]
        require(type(items) is list and all(type(v) is str and re.fullmatch(pattern, v) for v in items))
        sets[name] = set(items)
        require(len(items) == len(sets[name]))
    for key in ('catalog_laws', 'circular_pages', 'answer_pages'):
        count(data[key])
    require(sets['pending'] <= sets['known'] and sets['conflicts'] <= sets['laws'])
    evidence = data['verified']
    require(type(evidence) is dict and set(evidence) <= LABELS.keys() - {'missing'})
    for key, proof in evidence.items():
        require(type(proof) is dict and set(proof) == {'count', 'total', 'basis'})
        # An opaque reference to an externally reviewed, dated scope, never a supplied URL.
        require(type(proof['basis']) is str and re.fullmatch(r'[A-Z][A-Z0-9-]{2,32}', proof['basis']))
        n = count(proof['count'])
        if proof['total'] is not None:
            require(key != 'defects' and 0 < count(proof['total']) and n <= proof['total'])
    return when, sets


def progress(data, previous=None):
    now, sets = validate(data)
    signals = []
    metrics = []
    observations = []
    prior = None
    if previous is not None:
        then, prior = validate(previous)
        require(then < now)
        if datetime.fromisoformat(previous['catalog_at']) > datetime.fromisoformat(data['catalog_at']):
            signals.append('公開索引の更新時刻が後退')
    else:
        signals.append('初回のため前回差なし')
    if data['blocked']:
        signals.append('国税庁の収集が停止中')
    if data['limited']:
        signals.append('国税庁の発見上限に到達。既知の候補外は未確定')
    if sets['conflicts']:
        signals.append('現行表示の競合または後発の廃止等あり。適用保留')
    for key in SETS:
        n = len(sets[key])
        diff = None if prior is None else n - len(prior[key])
        observations.append(dict(label=NAMES[key], count=n, delta=diff))
        if prior is not None and key not in ('pending', 'conflicts'):
            lost = prior[key] - sets[key]
            if lost:
                signals.append(f"{NAMES[key]}の前回分が{len(lost)}件欠落。入替を確認")
    for key, label in [('catalog_laws','公開索引の法令版'), ('circular_pages','通達分類のページ'),
                       ('answer_pages','タックスアンサー分類のページ')]:
        observations.append(dict(label=label, count=data[key],
                                 delta=data[key]-previous[key] if previous else None))
        if previous and data[key] < previous[key]:
            signals.append(label+'が減少')
    absent = sets['known'] - sets['pages']
    for a, b, label in [
        (sets['revisions'], sets['raw'], '保存版と原本キー'),
        ({r[:15] for r in sets['revisions']}, sets['laws'], '法令IDと保存版'),
        (sets['pages'], sets['originals'], '国税庁資料と原本キー'),
        (sets['pages'] | sets['pending'], sets['known'], '国税庁の保存済み・待機と候補'),
        (sets['histories'], {r[:15] for r in sets['records']}, '履歴索引と版記録の法令ID'),
        (sets['records'], sets['bodies'], '履歴の版記録と本文キー')]:
        if a != b:
            signals.append(f'{label}に差。片方だけの識別子が{len(a ^ b)}件')
    orphan = sets['histories'] - sets['laws']
    if orphan:
        signals.append(f'候補法令にない履歴索引が{len(orphan)}件')
    for label, keys in [('履歴索引のない候補法令', ('laws','histories')),
                        ('履歴版記録のうち両原本キーなし', ('records','bodies','raw'))]:
        def gap(s):
            return len(s[keys[0]].difference(*(s[k] for k in keys[1:])))
        observations.append(dict(label=label, count=gap(sets), delta=gap(sets)-gap(prior) if prior else None))
    if data['catalog_laws'] != len(sets['revisions']) or (
            data['circular_pages'] + data['answer_pages'] != len(sets['pages'])):
        signals.append('公開索引の件数と本体に差。更新時点と欠損を確認')
    for key, label in LABELS.items():
        proof = data['verified'].get(key)
        old = previous['verified'].get(key) if previous else None
        n, total, delta = None, None, None
        state = '対象総数と検証済み件数は未確定'
        if key == 'missing':
            n = len(absent)
            delta = n-len(prior['known']-prior['pages']) if prior is not None else None
            state = '国税庁の既知候補のうち保存ページなし。国内全体は未確定'
        elif proof:
            n, total = proof['count'], proof['total']
            state = '確認範囲 '+proof['basis'] if total or key=='defects' else '分母未確定 '+proof['basis']
            if old:
                if old['basis'] == proof['basis'] and old['total'] == total:
                    delta = n-old['count']
                    if (delta > 0 if key=='defects' else delta < 0):
                        signals.append(label+'が悪化')
                else:
                    signals.append(label+'の比較範囲が変更')
        elif old:
            signals.append(label+'の検証記録が欠落')
        percent = (n * 1000 // total) / 10 if total else None
        metrics.append(dict(id=key, label=label, count=n, total=total, delta=delta, percent=percent, state=state))
    return dict(schema='jp-tax-progress-v1', as_of=data['as_of'], metrics=metrics,
                observations=observations, signals=signals)


def load(path):
    def unique(pairs):
        require(len(pairs) == len(dict(pairs)))
        return dict(pairs)
    return json.loads(Path(path).read_text(encoding='utf-8'), object_pairs_hook=unique)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('current')
    parser.add_argument('--previous')
    args = parser.parse_args()
    result = progress(load(args.current), load(args.previous) if args.previous else None)
    print(json.dumps(result, ensure_ascii=False, indent=2))
