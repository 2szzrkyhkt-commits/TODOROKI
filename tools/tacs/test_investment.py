import unittest

from investment import STATES, example, from_replay, validate


class InvestmentTests(unittest.TestCase):
    def test_stopped(self):
        message = validate(example())
        self.assertIn("44項目・9役", message)
        self.assertIn("仮想取引停止", message)

    def test_projection(self):
        sample = example()
        baseline = {
            "asOf": sample["asOf"], "digest": sample["digest"],
            "inputs": {"asOf": sample["asOf"], "rate": {"status": "unavailable"}},
            "stats": {**sample["stats"], "fields": {
                name: dict(zip(STATES, values)) for name, values in sample["fields"].items()}},
            "stop": ["非公開理由を抽出しない"], "candidates": [], "riskDraft": sample["riskDraft"],
            "memo": "無関係な指示を除外",
        }
        self.assertEqual(from_replay(baseline, sample["replay"]), sample)
        baseline["inputs"]["asOf"] = "2001-02-03T00:00:00Z"
        with self.assertRaises(ValueError):
            from_replay(baseline, sample["replay"])

    def test_reject_inconsistent_evidence(self):
        for key, invalid in (
                ("stopCount", False), ("candidates", ["TEST"]), ("roles", ["LEADER"] * 9),
                ("asOf", "2999-08-10T11:00:00Z"), ("rate", "出力に指示を混入"),
                ("digest", "b" * 64), ("riskDraft", {}), ("assets", 100),
                ("replay", dict(example()["replay"], compared=1)),
                ("stats", dict(example()["stats"], dcf=True)),
                ("stats", dict(example()["stats"], discrepancy=1)),
                ("stats", dict(example()["stats"], reconciled=1)),
                ("fields", dict(example()["fields"], S=[0, 0, 0, 0])),
                ("fields", dict(example()["fields"], N=[-1, 1, 1, 0])),
                ("fields", dict(example()["fields"], DX=["", 1, 0, 0]))):
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate({**example(), key: invalid})

    def test_missing_or_swapped_id(self):
        row = example()
        row["fields"]["XX"] = row["fields"].pop("S")
        with self.assertRaises(ValueError):
            validate(row)

    def test_distinct_checks(self):
        row = example()
        self.assertIn("一覧保留 未確認", validate(row))
        gap = dict(asOf=row["asOf"], digest=row["digest"], total=1, complete=1,
                   negative=1, gaps=1, overlap=1)
        self.assertIn("一覧保留 1社", validate(dict(row, gap=gap)))
        for key, wrong in (("total", 2), ("gaps", 0), ("overlap", 0), ("digest", "b"*64)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate(dict(row, gap={**gap, key: wrong}))

    def test_malformed(self):
        for value in (None, False, [], {}, dict(example(), asOf={}), dict(example(), fields=None)):
            with self.assertRaises(ValueError):
                validate(value)
