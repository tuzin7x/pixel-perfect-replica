"""Performance mission (2026-11-14): the pre-registered 85 % selection study."""
import datetime as dt

import numpy as np

from cs2ml.features import Match
from cs2ml.selection import GRID, choose_threshold, segment, study, wilson

DAY = 86400.0
T0 = 1.80e9   # after SCORED_FROM


def payload(n=900, seed=7):
    rng = np.random.default_rng(seed)
    teams = [f"t{i}" for i in range(10)]
    iso = lambda t: dt.datetime.fromtimestamp(t, dt.timezone.utc).isoformat()
    rows = []
    for i in range(n):
        a, b = rng.choice(teams, 2, replace=False)
        win = rng.random() < 1 / (1 + 10 ** ((int(b[1:]) - int(a[1:])) * 40 / 400))
        rows.append({"id": f"m{i}", "scheduled_at": iso(T0 + i * DAY * 0.3), "team1_id": str(a), "team2_id": str(b), "format": "BO3",
                     "team1_score": 2 if win else 0, "team2_score": 0 if win else 2})
    return {"finished": rows}


def test_wilson_and_segment():
    lo, hi = wilson(85, 100)
    assert 0.76 < lo < 0.8 and 0.9 < hi < 0.92
    s = segment(np.array([0.9, 0.8, 0.6]), np.array([1.0, 0.0, 1.0]), 0.75)
    assert s["n"] == 2 and s["accuracy"] == 0.5 and abs(s["coverage"] - 2 / 3) < 1e-3
    assert segment(np.array([0.9]), np.array([1.0]), None)["n"] == 0


def test_threshold_is_the_smallest_grid_value_reaching_the_target_with_coverage():
    conf = np.linspace(0.5, 0.99, 400)
    hit = (conf >= 0.8).astype(float)                       # perfect above 0.80, wrong below
    t = choose_threshold(conf, hit)
    ok = [g for g in GRID if (conf >= g).mean() >= 0.05 and hit[conf >= g].mean() >= 0.85]
    assert t == min(ok)                                     # the smallest one, by brute force
    below = [g for g in GRID if g < t]
    assert all(hit[conf >= g].mean() < 0.85 for g in below)
    assert choose_threshold(conf, np.zeros(400)) is None    # never reaches 85 %


def test_the_study_runs_and_test_labels_never_choose_the_threshold():
    p = payload()
    a = study(p)
    assert a["version"] == "selecao-85-v1" and set(a["candidates"]) == {"elo", "contextual_both", "agreement"}
    # flip every result of the last 20 % (the test): the thresholds chosen on validation do not move
    q = payload()
    cut = int(len(q["finished"]) * 0.8)
    for r in q["finished"][cut:]:
        r["team1_score"], r["team2_score"] = r["team2_score"], r["team1_score"]
    b = study(q)
    for k in a["candidates"]:
        assert a["candidates"][k]["validation"]["threshold"] == b["candidates"][k]["validation"]["threshold"]
    assert a["decision"].startswith(("recorte de 85%", "resultado negativo"))
