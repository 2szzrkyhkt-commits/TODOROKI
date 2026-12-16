import unittest
from copy import deepcopy
from jp_progress import progress, SETS, LABELS


def record():
    d = {key:[] for key in SETS}
    d.update(as_of='2020-01-02T03:00:00Z', catalog_at='2020-01-01T00:00:00Z',
             catalog_laws=0, circular_pages=0, answer_pages=0, verified={},
             blocked=True, limited=True, complete_listing=True)
    d['known']=['a'*64, 'b'*64]
    d['pending']=['a'*64, 'b'*64]
    return d


class Progress(unittest.TestCase):
    def test_coverage_unknown(self):
        r=progress(record())
        self.assertEqual(len(r['metrics']),len(LABELS))
        self.assertTrue(all(m['percent'] is None for m in r['metrics']))
        self.assertEqual(r['metrics'][-1]['count'],2)
        self.assertIsNone(r['metrics'][-1]['delta'])
        self.assertIn('収集が停止',str(r['signals']))

    def test_no_guess_or_duplicate(self):
        for patch in [dict(known=['a'*64]*2), dict(complete_listing=False), dict(known=[]),
                      dict(verified={'taxes':{'count':3,'total':2,'basis':'MOF'}}),
                      dict(verified={'laws':{'count':True,'total':2,'basis':'LAW'}}),
                      dict(as_of='2020-02-31T00:00:00Z'), dict(laws=['invalid']),
                      dict(verified={'tests':{'count':1,'total':0,'basis':'QA1'}})]:
            with self.assertRaises(ValueError):
                progress(record()|patch)
        with self.assertRaises(ValueError):
            progress(record(), record())

    def test_replacement_and_regression(self):
        prev=record()
        prev['verified']={'tests':dict(count=3,total=3,basis='NODE-V1'),
                          'audits':dict(count=4,total=4,basis='QA1')}
        current=deepcopy(prev)
        current['as_of']='2020-01-02T04:00:00Z'
        current['known'][0]=current['pending'][0]='c'*64
        del current['verified']['audits']
        current['verified']['tests']['count']=2
        r=progress(current,prev)
        self.assertEqual(next(m for m in r['metrics'] if m['id']=='tests')['percent'],66.6)
        for signal in ('入替','悪化','検証記録が欠落'):
            self.assertIn(signal,str(r['signals']))

    def test_history_not_backed_by_records(self):
        d=record()
        d['histories']=['A'*15]
        out=progress(d)
        for reason in ['候補法令にない履歴索引', '履歴索引と版記録']:
            self.assertIn(reason, str(out['signals']))

    def test_pending_is_not_missing_on_rescan(self):
        d=record()
        d['pages']=d['known']
        d['originals']=d['pages']
        self.assertEqual(progress(d)['metrics'][-1]['count'],0)
