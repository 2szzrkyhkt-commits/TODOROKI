"""Independent acceptance cases, including correctly formatted false reports."""

from copy import deepcopy
from datetime import date, timedelta
import unittest

from check import verify_finance, verify_staff
from finance import report
from hr import roster, design


def ledger():
    """One leap month of synthetic daily evidence with known totals."""
    rows = []
    for day in range(1, 30):
        when = date(2024, 2, day).isoformat()
        for s in 'adsense a8 tg amazon ofuse kindle booth digital other infra api ai expense'.split():
            kind = 'cost' if s in ('infra', 'api', 'ai', 'expense') else 'confirmed'
            rows.append(dict(id=f'{s}-{day}', source=s, kind=kind, start=when, end=when,
                             amount={'booth': 21000, 'expense': 1000}.get(s, 0)))
    return rows


class AuditFinance(unittest.TestCase):
    at = '2024-02-29'

    def test_accounting(self):
        rows = ledger()
        result = report(rows, self.at)
        self.assertTrue(verify_finance(rows, self.at, result))
        self.assertEqual(result['month']['profit'], 580000)
        self.assertEqual(result['month']['progress'], 116)
        self.assertEqual(result['day']['profit'], 20000)
        self.assertEqual(result['streak'], 1)
        self.assertIsNone(result['week']['profit'])
        sunday = (date.fromisoformat(self.at) - timedelta(days=4)).isoformat()
        closed = [r for r in rows if r['end'] <= sunday]
        previous = report(closed, sunday)
        self.assertTrue(verify_finance(closed, sunday, previous))
        self.assertEqual(previous['week']['profit'], 140000)

    def test_tampered(self):
        rows = ledger()
        valid = report(rows, self.at)
        for path, forged in (
                (('month', 'profit'), 579999), (('month', 'progress'), 100.0),
                (('day', 'sources', 0, 'confirmed'), False), (('day', 'delta'), 1),
                (('week', 'confirmed'), 0), (('streak',), 3),
                (('history', -1, 'profit'), 0), (('observations', 0, 'amount'), -1)):
            with self.subTest(field=path):
                edited = deepcopy(valid)
                target = edited
                for key in path[:-1]:
                    target = target[key]
                target[path[-1]] = forged
                with self.assertRaises(ValueError):
                    verify_finance(rows, self.at, edited)

    def test_duplicate(self):
        rows = ledger()
        result = report(rows, self.at)
        self.assertTrue(verify_finance(rows + rows, self.at, result))
        for extra in (dict(rows[0], id='other-id'), dict(rows[0], amount=1)):
            with self.assertRaises(ValueError):
                verify_finance(rows + [extra], self.at, result)

    def test_partial_and_gap(self):
        rows = ledger()
        forged = report(rows, self.at)
        for scope in ('life', 'partial'):
            restricted = [dict(rows[0], scope=scope)] + rows[1:]
            real = report(restricted, self.at)
            self.assertTrue(verify_finance(restricted, self.at, real))
            self.assertIsNone(real['month']['profit'])
            forged['observations'] = real['observations']
            with self.assertRaises(ValueError):
                verify_finance(restricted, self.at, forged)

    def test_invalid_and_missing(self):
        self.assertTrue(verify_finance([], self.at, report([], self.at)))
        for value in (None, {'amount': 0}, [], {'observations': []}):
            with self.assertRaises(ValueError):
                verify_finance([], self.at, value)
        for extra in (dict(source='broker'), dict(amount=False), dict(end='2024-03-01')):
            with self.assertRaises(ValueError):
                verify_finance([dict(ledger()[0], **extra)], self.at, {})


class AuditHR(unittest.TestCase):
    def test_new_candidates(self):
        people = roster()
        self.assertTrue(verify_staff(people))
        candidates = [design(g, people) for g in ('字幕同期検証', '音声目次検証', '読み上げ順序検証')]
        for candidate in candidates:
            self.assertTrue(verify_staff(people, candidate))
        with self.assertRaises(ValueError):
            verify_staff(people + candidates)
        with self.assertRaises(ValueError):
            verify_staff(people + candidates[:1], candidates[0])

    def test_authority(self):
        people = roster()
        for change in (dict(data=['原本']), dict(tools=['送信']), dict(permissions=['本番']),
                       dict(status='稼働中'), dict(security=False), dict(prompt='別命令')):
            with self.subTest(change=change), self.assertRaises(ValueError):
                verify_staff(people, dict(design('字幕同期検証', people), **change))
        altered = design('音声目次検証', people)
        altered['simulation']['before'] = 0
        with self.assertRaises(ValueError):
            verify_staff(people, altered)

    def test_independence(self):
        for rid, change in (('CONTROL', dict(boss='COO')), ('AUDITOR', dict(boss='LEADER')),
                            ('CTO', dict(boss='DEV')), ('COO', dict(forbidden=[])),
                            ('QA', dict(slot=1)), ('AI', {}), ('WRITER', dict(tools=['編集公開']))):
            people = roster()
            if rid == 'AI':
                people.pop()
            else:
                next(e for e in people if e['id'] == rid).update(change)
            with self.subTest(rid=rid), self.assertRaises(ValueError):
                verify_staff(people)
