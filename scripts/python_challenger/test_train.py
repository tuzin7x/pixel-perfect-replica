import csv
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from train import load_rows, chronological_splits, metrics, REQUIRED


class ChallengerContractTests(unittest.TestCase):
    def write(self, rows):
        f = tempfile.NamedTemporaryFile(mode="w", suffix=".csv", delete=False, newline="")
        with f:
            writer = csv.DictWriter(f, fieldnames=REQUIRED)
            writer.writeheader()
            writer.writerows(rows)
        return Path(f.name)

    def row(self, i):
        return {
            "match_id": str(i),
            "scheduled_at": (datetime(2024, 1, 1, tzinfo=timezone.utc) +
                             timedelta(days=i)).isoformat(),
            "team1_id": "a", "team2_id": "b",
            "team1_win": str(i % 2), "elo_prob": ".52",
            "elo_diff": str(i % 30), "form_diff": ".1",
            "team1_games": "20", "team2_games": "18",
        }

    def test_sorted_splits_and_embargo(self):
        rows = load_rows(self.write([self.row(i) for i in reversed(range(400))]))
        train, val, test = chronological_splits(rows)
        self.assertEqual(len(test), 80)
        self.assertLessEqual(train[-1]["time"],
                             val[0]["time"] - timedelta(hours=24))
        self.assertLessEqual(val[-1]["time"],
                             test[0]["time"] - timedelta(hours=24))
        self.assertEqual(test[0]["id"], "320")

    def test_rejects_duplicate_match(self):
        with self.assertRaisesRegex(ValueError, "duplicate"):
            load_rows(self.write([self.row(1), self.row(1)]))

    def test_rejects_nonfinite_features(self):
        r = self.row(1)
        r["elo_diff"] = "nan"
        with self.assertRaisesRegex(ValueError, "Nonfinite"):
            load_rows(self.write([r]))

    def test_metrics(self):
        score = metrics([1, 0], [.8, .2])
        self.assertAlmostEqual(score["brier"], .04)
        self.assertEqual(score["accuracy"], 1)
        self.assertGreater(score["log_loss"], 0)


if __name__ == "__main__":
    unittest.main()
