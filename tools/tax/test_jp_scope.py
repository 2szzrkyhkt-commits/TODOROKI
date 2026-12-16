import unittest
from jp_scope import reconcile, review_inventory, SCOPE
from test_jp_progress import record

OLD = '000AC0000000001_20100101_000AC0000000002'
OTHER = '000AC0000000001_20200301_000AC0000000003'
DAY = '2020-02-29'


def note(**changes):
    return dict({'basis': 'JP-001', 'as_of': DAY, 'complete': True,
                 'force': [['2010-01-01', '2016-01-01']], 'application': [],
                 'transition': []}, **changes)


class ReviewScope(unittest.TestCase):
    def test_complete_listing_only(self):
        data = record() | dict(as_of='2020-02-28T15:00:00Z', catalog_laws=1,
                               laws=[OLD[:15]], revisions=[OLD], raw=[OLD])
        self.assertEqual(review_inventory(data, {}, DAY)['revisions']['pending'], [OLD])
        for patch in (dict(complete_listing=False), dict(raw=[OTHER]), dict(raw=[OLD, OTHER]),
                      dict(revisions=[]), dict(laws=[]), dict(catalog_laws=2),
                      dict(as_of='2020-02-28T14:59:59Z'), dict(complete_listing=1)):
            with self.assertRaises(ValueError):
                review_inventory(data | patch, {}, DAY)

    def check_group(self, group, **changes):
        result = reconcile([OLD], {OLD: note(**changes)}, DAY)
        self.assertEqual(result['revisions'][group], [OLD])
        self.assertTrue(result['retain_all'])

    def test_reference_is_kept(self):
        self.assertEqual(SCOPE['history_start'], '2016-01-01')
        self.assertIsNone(SCOPE['denominator'])
        self.check_group('reference')

    def test_earlier_law_still_in_force_on_first_day(self):
        self.check_group('include', force=[['2010-01-01', '2016-01-02']])

    def test_carryover_and_application(self):
        self.check_group('include', transition=[['2016-01-01', '2016-04-01']])
        self.check_group('include', application=[['2015-04-01', '2016-04-01']], complete=False)

    def test_last_day_and_day_after(self):
        self.check_group('include', application=[[DAY, '2020-03-01']])
        self.check_group('reference', force=[['2020-03-01', '2021-01-01']])

    def test_missing_and_stale_evidence(self):
        self.check_group('pending', complete=False)
        self.check_group('pending', as_of='2020-02-28', transition=[['2016-01-01', DAY]])
        result = reconcile([OLD, OTHER], {}, DAY)
        self.assertEqual(result['revisions']['pending'], [OLD, OTHER])

    def test_reject_invalid_evidence_even_after_a_match(self):
        for changes in (dict(complete=1), dict(transition=[[DAY, DAY]]),
                        dict(force=[[DAY, '2019-01-01']]), dict(as_of='2019-02-29'),
                        dict(transition=[['2016-01-01', None]]), dict(basis='')):
            with self.assertRaises(ValueError):
                reconcile([OLD], {OLD: note(application=[['2017-01-01', DAY]], **changes)}, DAY)

    def test_reject_unknown_and_duplicate_inventory_and_bad_cutoff(self):
        for ids, reviews, cutoff in (([OLD], {OTHER: note()}, DAY), ([OLD, OLD], {}, DAY),
                                     ([OLD], {}, '2015-12-31'), ([OLD], {}, '9999-12-31')):
            with self.assertRaises(ValueError):
                reconcile(ids, reviews, cutoff)
