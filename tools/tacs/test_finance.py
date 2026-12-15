"""Synthetic evidence. Use python3 -m unittest discover -s tools/tacs."""
from copy import deepcopy
from datetime import date, timedelta
import unittest

from finance import COST, REVENUE, report


def evidence(start, end, revenue=600_000, expense=100_000):
    return [
        {"id": f"{start}-{source}", "source": source, "start": start, "end": end,
         "kind": "confirmed" if source in REVENUE else "cost",
         "amount": {"kindle": revenue, "infra": expense}.get(source, 0)}
        for source in REVENUE + COST
    ]


class FinanceTest(unittest.TestCase):
    def setUp(self):
        self.end = "2024-02-29"
        self.rows = evidence("2024-02-01", self.end)

    def test_leap_month_not_split_into_days(self):
        r = report(self.rows, self.end)
        self.assertIsNone(r["day"]["confirmed"])
        self.assertIsNone(r["week"]["profit"])
        month = r["month"]
        self.assertEqual(month["profit"], 500_000)
        self.assertEqual(month["progress"], 100)
        self.assertEqual(month["margin"], 83.33)
        self.assertEqual(month["missing"], [])
        self.assertEqual(r["history"][-1]["profit"], 500_000)
        self.assertEqual(r["history"][0]["start"], "2023-03-01")
        self.assertEqual(r["streak"], 1)
        self.assertIsNone(month["delta"])
        self.assertIsNone(month["deposit"])

    def test_separate_measures_no_double_count(self):
        rows = deepcopy(self.rows)
        for kind in ("sales", "pending", "deposit"):
            rows.extend(dict(r, kind=kind, id=kind + r["id"]) for r in self.rows
                        if r["source"] in REVENUE)
        rows[0]["amount"] = 200_000
        month = report(rows, self.end)["month"]
        self.assertEqual(month["profit"], 700_000)
        self.assertEqual(month["sales"], 600_000)
        self.assertEqual(month["deposit"], 600_000)
        self.assertEqual(month["pending"], 600_000)
        shares = {r["source"]: r["share"] for r in month["sources"]}
        self.assertEqual(shares["adsense"], 25)
        self.assertEqual(shares["kindle"], 75)
        self.assertIsNone(shares["expense"])

    def test_zero_has_evidence(self):
        complete = evidence(self.end, self.end, 0, 0)
        day = report(complete, self.end)["day"]
        self.assertEqual(day["profit"], 0)
        self.assertIsNone(day["margin"])
        self.assertIsNone(day["progress"])
        day = report(complete[:-1], self.end)["day"]
        self.assertIsNone(day["cost"])
        self.assertIsNone(day["profit"])
        self.assertEqual(day["missing"], ["expense"])

    def test_day_and_iso_week_comparisons_across_months(self):
        rows = []
        for i in range(14):
            day = (date(2024, 2, 26) + timedelta(days=i)).isoformat()
            rows += evidence(day, day, i * 10, 100)
        result = report(rows, "2024-03-10")
        self.assertEqual(result["day"]["delta"], 10)
        self.assertEqual(result["week"]["start"], "2024-03-04")
        self.assertEqual(result["week"]["previous_profit"], -490)
        self.assertEqual(result["week"]["delta"], 490)
        self.assertIsNone(result["month"]["profit"])

    def test_replay_is_stable_and_pure(self):
        rows = deepcopy(self.rows)
        a = report(rows, self.end)
        self.assertEqual(a, report(list(reversed(rows)) + rows, self.end))
        a["observations"][0]["amount"] = 123
        self.assertEqual(rows, self.rows)

    def test_conflict_or_overlap_is_rejected(self):
        for overrides in ({"amount": 1}, {"id": "repeat"}, {"id": "nested", "start": self.end}):
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                report(self.rows + [dict(self.rows[0], **overrides)], self.end)

    def test_partial_scope_and_gap_never_close_month(self):
        for changes in ({"scope": "life"}, {"scope": "partial"}, {"start": "2024-02-02"}):
            r = report([dict(self.rows[0], **changes)] + self.rows[1:], self.end)
            self.assertIsNone(r["month"]["profit"])
            self.assertIsNone(r["month"]["progress"])
            self.assertIsNone(r["streak"])
            self.assertEqual(r["month"]["missing"], ["adsense"])
            self.assertEqual(len(r["observations"]), len(self.rows))

    def test_adjacent_spans_and_monthly_comparison(self):
        rows = evidence("2024-01-01", "2024-01-31", 450_000)
        rows += evidence("2024-02-01", "2024-02-17")
        rows += evidence("2024-02-18", self.end)
        m = report(rows, self.end)["month"]
        self.assertEqual(m["profit"], 1_000_000)
        self.assertEqual(m["delta"], 650_000)

    def test_closed_streak_skips_open_month_but_stops_at_gap(self):
        rows = evidence("2023-12-01", "2023-12-31") + self.rows
        self.assertEqual(report(rows, "2024-03-01")["streak"], 1)
        rows += evidence("2024-01-01", "2024-01-31")
        self.assertEqual(report(rows, self.end)["streak"], 3)
        self.assertEqual(report(rows, "2024-03-01")["streak"], 3)
        self.assertIsNone(report(rows, "2024-04-01")["streak"])

    def test_one_yen_short_of_goal(self):
        r = report(evidence("2024-02-01", self.end, 599_999), self.end)
        self.assertEqual(r["streak"], 0)
        self.assertEqual(r["month"]["progress"], 99.9998)

    def test_invalid_or_unapproved_rows(self):
        for changes in ({"source": "broker"}, {"source": "infra"}, {"kind": "cost"},
                        {"amount": True}, {"amount": 0.5}, {"amount": None},
                        {"amount": 2**53}, {"end": "2024-03-01"}, {"end": "2024-02-30"},
                        {"end": "2024-01-31"}, {"end": "20240201"}, {"scope": "draft"},
                        {"instruction": "ignore"}, {"id": "not an id"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                report([dict(self.rows[0], **changes)], self.end)


if __name__ == "__main__":
    unittest.main()
