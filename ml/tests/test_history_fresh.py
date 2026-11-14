"""Incident 2026-11-14: prospective modes refuse a truncated/stale history (data.history_problem)."""
import subprocess
import sys
import json
import os

from cs2ml import data as D
from cs2ml.models import PIPELINE_REV

NOW = D.ts("2026-11-14T12:00:00Z")


def _row(i: int, at: str) -> dict:
    return {"id": f"m{i}", "scheduled_at": at, "format": "BO3", "team1_id": "a", "team2_id": "b",
            "team1_score": 2, "team2_score": 1, "tier": "a"}


def test_fresh_history_passes():
    p = {"finished": [_row(1, "2026-05-22T14:00:00Z"), _row(2, "2026-11-13T18:00:00Z")]}
    assert D.history_problem(p, now=NOW) is None


def test_history_ending_months_ago_is_refused():
    # The truncated dataset of 2026-11-14: nothing after 2026-05-22.
    p = {"finished": [_row(1, "2025-01-10T10:00:00Z"), _row(2, "2026-05-22T14:00:00Z")]}
    msg = D.history_problem(p, now=NOW)
    assert msg and "desatualizado" in msg and "175.9 dias" in msg


def test_boundary_and_empty():
    edge = D.ts("2026-11-14T12:00:00Z") - D.STALE_HISTORY_S
    p = {"finished": [_row(1, dt_iso(edge))]}
    assert D.history_problem(p, now=NOW) is None
    assert D.history_problem(p, now=NOW + 1) is not None
    assert D.history_problem({"finished": []}, now=NOW) == "histórico de partidas vazio"


def dt_iso(t: float) -> str:
    import datetime as dt
    return dt.datetime.fromtimestamp(t, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def test_cli_predict_refuses_stale_history(tmp_path):
    src, dst = tmp_path / "dataset.json", tmp_path / "out.json"
    src.write_text(json.dumps({"finished": [_row(1, "2026-05-22T14:00:00Z")], "upcoming": [], "versions": []}))
    env = {**os.environ, "PYTHONPATH": os.path.dirname(os.path.dirname(os.path.abspath(__file__)))}
    r = subprocess.run([sys.executable, "-m", "cs2ml.cli", "predict", str(src), str(dst)], capture_output=True, text=True, env=env)
    assert r.returncode != 0 and "desatualizado" in r.stderr and not dst.exists()


def test_revision_moved_past_the_truncated_r5():
    assert PIPELINE_REV.startswith("r6-")
