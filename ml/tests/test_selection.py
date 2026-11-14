"""Performance mission (2026-11-14): the pre-registered 85 % selection study."""
import datetime as dt

import numpy as np

from cs2ml.features import Match
import json
import os

from cs2ml.roi import net_price
from cs2ml.selection import (GRID, MIN_PRICED, MIN_PRICED_SHARE, choose_threshold, decision, profit_status, reclassify, segment, study,
                             value, wilson)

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
    assert a["version"] == "selecao-85-v1.1" and set(a["candidates"]) == {"elo", "contextual_both", "agreement"}
    assert all(c["profitStatus"] in ("nao_avaliado", "amostra_insuficiente") for c in a["candidates"].values())   # no prices here
    # flip every result of the last 20 % (the test): the thresholds chosen on validation do not move
    q = payload()
    cut = int(len(q["finished"]) * 0.8)
    for r in q["finished"][cut:]:
        r["team1_score"], r["team2_score"] = r["team2_score"], r["team1_score"]
    b = study(q)
    for k in a["candidates"]:
        assert a["candidates"][k]["validation"]["threshold"] == b["candidates"][k]["validation"]["threshold"]
    assert a["decision"].startswith(("critério de acerto atendido", "resultado negativo"))
    assert "comprovado" not in a["decision"]


# ---- v1.1 profit gate (amendment 2): a ROI interval decides only with enough, representative prices ----

def _segment(n_sel, wins, priced_ids, price1=0.85):
    """n_sel selected fixtures, all on team 1 (p = 0.9); the first `wins` won. `priced_ids`: which have a price."""
    ids = [f"s{i}" for i in range(n_sel)]
    y = np.array([1.0 if i < wins else 0.0 for i in range(n_sel)])
    p = np.full(n_sel, 0.9)
    market = {ids[i]: price1 for i in priced_ids}
    return value(np.arange(n_sel), p, y, market, ids)


def test_one_priced_winner_is_never_profit():
    # The review's proof: 200 selected, 175 wins, a single priced winner at 0.85 -> ROI +15.42 %, collapsed interval.
    v = _segment(200, 175, [0])
    assert v["priced"] == 1 and v["selected"] == 200 and v["pricedShare"] == 0.005
    assert abs(v["roi"] - (1 / net_price(0.85) - 1)) < 1e-4 and abs(v["roi"] - 0.1542) < 1e-4
    assert v["roiLo95"] == v["roiHi95"] and v["sameOutcomeEverywhere"]          # the v1 gate would approve this
    assert v["roiLo95Gate"] < 0                                                 # the Wilson side does not collapse
    assert profit_status(True, v) == "amostra_insuficiente"


def test_zero_and_few_prices_are_insufficient():
    assert profit_status(True, _segment(200, 175, [])) == "amostra_insuficiente"
    few = _segment(200, 175, list(range(20)))                                   # 20 priced, all winners
    assert few["priced"] == 20 and few["roiLo95"] > 0 and profit_status(True, few) == "amostra_insuficiente"
    assert profit_status(True, _segment(400, 380, list(range(MIN_PRICED - 1)))) == "amostra_insuficiente"


def test_low_price_coverage_is_not_representative():
    v = _segment(400, 380, list(range(120)), price1=0.70)                     # 120 priced of 400 (30 %), strong edge
    assert v["priced"] >= MIN_PRICED and v["pricedShare"] < MIN_PRICED_SHARE and v["roiLo95Gate"] > 0
    assert profit_status(True, v) == "cobertura_insuficiente"


def test_adequate_samples_give_approved_rejected_or_inconclusive():
    def seg(wins, price):                                                       # 160 priced of 200 selected
        ids = [f"s{i}" for i in range(200)]
        y = np.array([1.0 if (i < wins or i >= 160) else 0.0 for i in range(200)])
        return value(np.arange(200), np.full(200, 0.9), y, {ids[i]: price for i in range(160)}, ids)
    ok = seg(150, 0.70)                                                         # 93.8 % at ~0.72 net
    assert ok["pricedShare"] == 0.8 and profit_status(True, ok) == "aprovado"
    bad = seg(120, 0.90)                                                        # 75 % at ~0.91 net
    assert profit_status(True, bad) == "reprovado"
    flat = seg(139, 0.85)                                                       # 86.9 % at ~0.866 net
    assert flat["roiLo95Gate"] < 0 < flat["roiHi95Gate"] and profit_status(True, flat) == "inconclusivo"


def test_all_winners_cannot_approve_on_a_collapsed_bootstrap():
    v = _segment(120, 120, list(range(100)), price1=0.97)                      # 100/100 at ~0.981 net: +1.9 % each
    assert v["roiLo95"] == v["roiHi95"] > 0                                     # bootstrap alone: "profit"
    assert v["roiLo95Wilson"] < 0 and profit_status(True, v) == "inconclusivo"


def test_profit_is_not_evaluated_without_the_accuracy_criterion():
    v = _segment(200, 190, list(range(180)), price1=0.60)
    assert profit_status(True, v) == "aprovado" and profit_status(False, v) == "nao_avaliado"
    d = decision({"x": {"passes85": True, "profitStatus": "inconclusivo"}})
    assert "não demonstra taxa verdadeira" in d and "comprovado" not in d


def test_stored_runs_keep_their_negative_decision():
    here = os.path.dirname(os.path.abspath(__file__))
    data = os.path.join(here, "..", "..", "docs", "research", "data")
    run1 = reclassify(json.load(open(os.path.join(data, "selecao-85-v1-run1-43629196868.json"), encoding="utf-8")))
    run2 = reclassify(json.load(open(os.path.join(data, "selecao-85-v1-run2-43631415070.json"), encoding="utf-8")))
    # run 1 (truncated history): the accuracy criterion was met by contextual_both, but no fixture had a price
    assert run1["candidates"]["contextual_both"]["passes85"] and run1["candidates"]["contextual_both"]["profitStatus"] == "amostra_insuficiente"
    # run 2 (the deciding one): negative; 94 priced of 391 selected would not be representative either
    c2 = run2["candidates"]["contextual_both"]
    assert not c2["passes85"] and c2["profitStatus"] == "nao_avaliado" and run2["decision"].startswith("resultado negativo")
    assert c2["testValue"]["priced"] == 94 and c2["testValue"]["selected"] == 391
    assert profit_status(True, c2["testValue"]) == "amostra_insuficiente"      # 94 < 100 even if it had passed
    assert not any(c["passesProfit"] for r in (run1, run2) for c in r["candidates"].values())
