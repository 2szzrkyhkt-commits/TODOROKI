"""Synthetic e-Gov wrapper and history fixtures only."""
import copy
import json
import sqlite3
import unittest
import xml.etree.ElementTree as ET

import jp_law as law

LAW = '000AC0000000001'
OLD = LAW + '_20200101_000AC0000000002'
NEW = LAW + '_20200401_000AC0000000003'


def article(num, text):
    return (f'<Article Num="{num}"><ArticleTitle>第{num}条</ArticleTitle>'
            f'<Paragraph Num="1"><Sentence>{text}</Sentence></Paragraph></Article>')


def fixture(rev, main='', extra='', status='CurrentEnforced'):
    data = {'law_revision_id': rev, 'law_title': '模擬法', 'amendment_promulgate_date': '2019-12-03',
            'amendment_enforcement_date': '2020-01-01' if rev == OLD else '2020-04-01',
            'current_revision_status': status, 'repeal_status': 'None'}
    fields = ''.join(f'<{k}>{v}</{k}>' for k, v in data.items())
    main = main or article(1, '模擬本文')
    raw = (f'<law_data_response><law_info><law_id>{LAW}</law_id><law_num>模擬第一号</law_num>'
           f'<promulgation_date>2010-10-01</promulgation_date></law_info>'
           f'<revision_info>{fields}<repeal_date/></revision_info><law_full_text><Law Lang="ja">'
           f'<LawNum>模擬第一号</LawNum><LawBody><LawTitle>模擬法</LawTitle>'
           f'<MainProvision><Chapter>{main}</Chapter></MainProvision>{extra}</LawBody></Law>'
           '</law_full_text></law_data_response>').encode()
    return {'law_id': LAW, 'revision_id': rev, 'revision_info': data, 'title': data['law_title'],
            'sha256': law.digest(raw), 'bytes': len(raw), 'collected_at': '2020-05-01T06:00:00Z'}, raw


def history():
    rows = []
    for rev, status in ((OLD, 'PreviousEnforced'), (NEW, 'CurrentEnforced')):
        info = fixture(rev, status=status)[0]['revision_info']
        rows.append(dict(revision_id=rev, enforcement_date=info['amendment_enforcement_date'],
                         promulgation_date=info['amendment_promulgate_date'], official_status=status,
                         repeal_status='None', revision_info=info))
    checks = [dict(revision_id=rid, state='verified_body', bytes=data['bytes'], sha256=data['sha256'])
              for rid in (NEW, OLD) for data, _ in [fixture(rid)]]
    return dict(schema=1, law_id=LAW, source_index_sha256='a' * 64, official_revision_count=2,
                body_checks=checks,
                checked_at='2020-05-01T15:01:00Z', as_of='2020-05-02', revisions=rows)


class LawTest(unittest.TestCase):
    def setUp(self):
        self.db = law.connect(':memory:')
        self.addCleanup(self.db.close)

    def test_index_only_top_level_articles_and_independent_supplements(self):
        extra = ('<SupplProvision>' + article(1, '附則') + '</SupplProvision>'
                 '<SupplProvision AmendLawNum="模擬第二号"><Paragraph Num="1">経過措置'
                 '</Paragraph></SupplProvision>')
        main = article(1, '本文') + article('2_3', '<NewProvision>' + article(1, '引用') + '</NewProvision>')
        inputs = fixture(OLD, main, extra)
        self.assertEqual(law.ingest(self.db, *inputs)['indexed'], 4)
        self.assertEqual(law.ingest(self.db, *inputs)['state'], 'already_indexed')
        self.assertEqual(len(law.search(self.db, number='1')), 2)
        self.assertEqual(law.search(self.db, '経過措置')[0]['number'], 'P1')
        self.assertEqual(law.search(self.db, '引用')[0]['number'], '2_3')
        self.assertEqual(law.search(self.db, "' OR 1=1 --"), [])
        self.assertEqual(law.search(self.db, '%'), [])
        self.assertEqual(law.search(self.db, '模擬法', offset=4), [])

    def test_duplicate_number_rolls_back(self):
        with self.assertRaises(sqlite3.IntegrityError):
            law.ingest(self.db, *fixture(OLD, article(1, '甲') + article(1, '乙')))
        self.assertFalse(law.search(self.db))
        self.assertFalse(self.db.execute('SELECT * FROM edition').fetchall())

    def test_conflict_does_not_replace_original(self):
        law.ingest(self.db, *fixture(OLD))
        with self.assertRaises(ValueError):
            law.ingest(self.db, *fixture(OLD, article(1, '差替')))
        self.assertEqual(len(law.search(self.db, '模擬本文')), 1)

    def test_mismatched_bytes_digest_and_metadata(self):
        meta, raw = fixture(OLD)
        for key, bad in [('bytes', len(raw) + 1), ('sha256', 'a' * 64), ('revision_id', NEW),
                         ('law_id', LAW[::-1]), ('title', '別法'), ('collected_at', '2020-03-01')]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                law.ingest(self.db, dict(meta, **{key: bad}), raw)
        meta['revision_info']['amendment_enforcement_date'] = '2020-03-02'
        with self.assertRaises(ValueError):
            law.ingest(self.db, meta, raw)

    def test_reject_bad_xml_even_when_digest_matches(self):
        meta, raw = fixture(OLD)
        for bad in (raw[:-1], b'<!DOCTYPE law_data_response [<!ENTITY x "x">]>' + raw,
                    raw.replace(b'<law_info>', b'<Error/><law_info>'), raw.replace(OLD.encode(), NEW.encode()),
                    raw.replace(b'<Sentence>', b'<Sentence>' + b'<x>' * 120 + b'</x>' * 120),
                    raw.replace(b'<LawNum>', b'<LawNum>Z'), raw.decode().encode('utf-16')):
            with self.assertRaises((ValueError, ET.ParseError)):
                law.ingest(self.db, dict(meta, bytes=len(bad), sha256=law.digest(bad)), bad)
        self.assertFalse(law.search(self.db))

    def test_large_document_renumbering_and_ambiguous_duplicates(self):
        large = article(1, '資料' * 90000)
        first = large + article('29_4', '共通部分') + article(31, '削除') + article(32, '削除')
        second = large + article('29_4', '新設') + article('29_5', '共通部分') + article(33, '削除')
        law.ingest(self.db, *fixture(OLD, first))
        law.ingest(self.db, *fixture(NEW, second))
        changes = law.diff(self.db, OLD, NEW)
        self.assertEqual(changes['renumber_candidates'], [{'from': ('main', '29_4'), 'to': ('main', '29_5')}])
        self.assertEqual(changes['changed'], [('main', '29_4')])
        self.assertEqual(changes['added'], [('main', '29_5'), ('main', '33')])
        self.assertEqual(changes['removed'], [('main', '31'), ('main', '32')])
        self.assertEqual(changes['legal_impact'], 'unverified')

    def test_enforcement_boundaries_no_fallback(self):
        law.ingest(self.db, *fixture(OLD))
        h = history()
        self.assertEqual(law.select_revision(self.db, h, '2020-03-31'), OLD)
        with self.assertRaises(ValueError):
            law.select_revision(self.db, h, '2020-04-01')
        law.ingest(self.db, *fixture(NEW))
        self.assertEqual(law.select_revision(self.db, h, '2020-04-01'), NEW)
        self.assertEqual(law.select_revision(self.db, h, '2020-05-02'), NEW)
        for when in ('2019-12-31', '2020-02-30', '2020-05-03', '20200401'):
            with self.assertRaises(ValueError):
                law.select_revision(self.db, h, when)

    def test_inconsistent_or_unconfirmed_history(self):
        law.ingest(self.db, *fixture(OLD))
        law.ingest(self.db, *fixture(NEW))
        h = history()
        for bad in (dict(h, official_revision_count=3), dict(h, revisions=h['revisions'][:1], official_revision_count=1),
                    dict(h, body_checks=[{'revision_id': NEW, 'sha256': '0' * 64}]),
                    dict(h, as_of='2020-05-01')):
            with self.assertRaises(ValueError):
                law.select_revision(self.db, bad, '2020-04-03')
        for key, field, value in (('official_status', 'current_revision_status', 'Bill'),
                                  ('repeal_status', 'repeal_status', 'Suspend'),
                                  ('enforcement_date', 'amendment_enforcement_date', None),
                                  ('promulgation_date', 'amendment_promulgate_date', '2020-05-01')):
            bad = copy.deepcopy(h)
            row = bad['revisions'][1]
            row[key] = row['revision_info'][field] = value
            with self.assertRaises(ValueError):
                law.select_revision(self.db, bad, '2020-04-03')

    def test_multiple_editions_same_day(self):
        law.ingest(self.db, *fixture(OLD))
        law.ingest(self.db, *fixture(NEW))
        h = history()
        extra = copy.deepcopy(h['revisions'][1])
        extra['revision_id'] = extra['revision_info']['law_revision_id'] = NEW[:-1] + '7'
        h['revisions'].append(extra)
        h['official_revision_count'] += 1
        with self.assertRaises(ValueError):
            law.select_revision(self.db, h, '2020-04-03')

    def test_archive_and_history_status_conflicts(self):
        meta, raw = fixture(NEW)
        for key, value in [('current_revision_status', 'UnEnforced'), ('repeal_status', 'Suspend')]:
            bad = copy.deepcopy(meta)
            bad['revision_info'][key] = value
            with self.assertRaises(ValueError):
                law.ingest(self.db, bad, raw)
        bad_raw = raw.replace(b'CurrentEnforced', b'UnEnforced')
        with self.assertRaises(ValueError):
            law.ingest(self.db, dict(meta, sha256=law.digest(bad_raw), bytes=len(bad_raw)), bad_raw)
        law.ingest(self.db, *fixture(OLD))
        law.ingest(self.db, meta, raw)
        h = history()
        first = h['revisions'][0]
        first['official_status'] = first['revision_info']['current_revision_status'] = 'CurrentEnforced'
        with self.assertRaises(ValueError):
            law.select_revision(self.db, h, '2020-02-01')

    def test_history_body_checks(self):
        meta, raw = fixture(NEW)
        law.ingest(self.db, meta, raw)
        check = dict(revision_id=NEW, state='verified_body', bytes=len(raw), sha256=meta['sha256'])
        h = history()
        other = h['body_checks'][1]
        self.assertEqual(law.select_revision(self.db, h, '2020-04-01'), NEW)
        for bad in ([], [check], [other], [check, check], [dict(check, sha256=''), other],
                    [dict(check, bytes=9), other], [dict(check, state='unverified'), other]):
            with self.assertRaises(ValueError):
                law.select_revision(self.db, dict(h, body_checks=bad), '2020-04-01')

    def test_archive_repeal_cannot_be_overridden_by_index(self):
        meta, raw = fixture(NEW)
        raw = raw.replace(b'<repeal_date/>', b'<repeal_date>2020-04-02</repeal_date>')
        meta.update(sha256=law.digest(raw), bytes=len(raw))
        with self.assertRaises(ValueError):
            law.ingest(self.db, meta, raw)
        meta['revision_info']['repeal_date'] = '2020-04-02'
        law.ingest(self.db, meta, raw)
        h = history()
        h['body_checks'][0].update(bytes=len(raw), sha256=meta['sha256'])
        with self.assertRaises(ValueError):
            law.select_revision(self.db, h, '2020-04-03')

    def test_extract_and_related_rule_review(self):
        for revision, extract in ((OLD, 'false'), (NEW, 'true')):
            extra = f'<SupplProvision Extract="{extract}">' + article(1, '附則') + '</SupplProvision>'
            law.ingest(self.db, *fixture(revision, extra=extra))
        self.assertIn('Extract=true', law.search(self.db, '附則', revision=NEW)[0]['flags'])
        annotation = dict(section='suppl:1:', number='1', verification='pending',
                          evidence='模擬参考1', tax='模擬税', checked_at='2020-05-01')
        law.annotate(self.db, OLD, [annotation])
        changes = law.diff(self.db, OLD, NEW)
        self.assertEqual(changes['changed'], [('suppl:1:', '1')])
        self.assertEqual(changes['annotations_to_review'][0]['evidence'], annotation['evidence'])
        with self.assertRaises(ValueError):
            law.annotate(self.db, OLD, [dict(annotation, section=None)])

    def test_application_is_manual_and_distinct(self):
        law.ingest(self.db, *fixture(NEW))
        row = dict(section='main', number='1', verification='reviewed', evidence='検証1', tax='模擬税',
                   jurisdiction='模擬県', conditions='模擬対象', checked_at='2020-05-03', related='関連法令第二条',
                   applies_from='2020-06-01', applies_until='2021-06-01', formula='未実行')
        law.annotate(self.db, NEW, [row])
        hit = law.search(self.db, '関連法令')[0]
        self.assertEqual((hit['original_promulgated'], hit['promulgated'], hit['enforced']),
                         ('2010-10-01', '2019-12-03', '2020-04-01'))
        self.assertEqual(hit['annotations'][0]['applies_from'], '2020-06-01')
        self.assertNotIn('source_url', json.dumps(hit))
        with self.assertRaises(ValueError):
            law.annotate(self.db, NEW, [dict(row, evidence='検証2'), dict(row, applies_until='2020-06-01')])
        self.assertEqual(len(law.search(self.db)[0]['annotations']), 1)


if __name__ == '__main__':
    unittest.main()
