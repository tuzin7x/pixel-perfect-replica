import json

import numpy as np

from cs2ml.features import EMBARGO, FEATURE_NAMES, Match, build
from cs2ml.models import PIPELINE_REV, make, paired_bootstrap, symmetrize
from cs2ml.pipeline import evaluate

DAY = 86400.0


def hist(n=60, seed=1):
    rng = np.random.default_rng(seed)
    teams = [f"t{i}" for i in range(8)]
    out = []
    for i in range(n):
        a, b = rng.choice(teams, 2, replace=False)
        win = rng.random() < 0.5 + 0.05 * (int(a[1:]) - int(b[1:]))
        out.append(Match(f"m{i}", 1.7e9 + i * DAY * 0.7, str(a), str(b), "BO3", 0, 2 if win else rng.integers(0, 2), rng.integers(0, 2) if win else 2))
    return out


def feats(ms, mid):
    X, _, ids, *_ = build(ms)
    return X[ids.index(mid)]


def test_own_result_never_leaks():
    ms = hist()
    target = ms[40]
    flipped = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa) if m.id == target.id else m for m in ms]
    assert feats(ms, target.id) == feats(flipped, target.id)


def test_results_inside_embargo_never_leak():
    ms = hist()
    target = ms[40]
    late = [m for m in ms if target.at - EMBARGO < m.at < target.at]
    assert late, "fixture must have games inside the embargo"
    changed = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa) if m in late else m for m in ms]
    assert feats(ms, target.id) == feats(changed, target.id)


def test_future_games_never_leak():
    ms = hist()
    assert feats(ms, "m30") == feats(ms[:31], "m30")


def test_targets_are_forecast_only_and_respect_as_of():
    ms = hist()
    tgt = Match("x", ms[-1].at + 3 * DAY, "t1", "t2", "BO3", 0)
    *_, tX1, _ = build(ms, targets=[tgt], as_of=ms[-1].at + 2 * DAY)
    *_, tX2, _ = build(ms, targets=[tgt, Match("y", ms[-1].at + 4 * DAY, "t1", "t2", "BO3", 0, 2, 0)], as_of=ms[-1].at + 2 * DAY)
    assert tX1[0] == tX2[0]


def test_orientation_symmetry():
    ms = hist(200)
    X, y, *_ = build(ms)
    X, y = np.array(X, float), np.array(y, float)
    for fam in ("elo", "logreg"):
        m = make(fam, {"C": 0.3}).fit(X, y)
        S = symmetrize(X, y)[0][len(X):]
        assert np.allclose(m.predict(X) + m.predict(S), 1.0, atol=1e-9)
    assert len(FEATURE_NAMES) == X.shape[1]


def test_bootstrap_sign():
    y = np.array([1, 0] * 200, float)
    good = np.where(y == 1, 0.7, 0.3)
    bs = paired_bootstrap(np.full(len(y), 0.5), good, y)
    assert bs["hi95"] < 0


def test_per_version_promotion_is_off():
    """Only the family record promotes (quant review round 2): a single version with a strong
    record is reported, never promoted, and a champion is never swapped automatically."""
    settled = []
    for i in range(200):
        y = i % 2 == 0
        settled.append({"model_version": "elo-series-v1/k24", "match_id": str(i), "team1_prob": 0.5, "team1_won": y})
        settled.append({"model_version": "lgbm-x", "match_id": str(i), "team1_prob": 0.7 if y else 0.3, "team1_won": y})
    cur = {"rev": PIPELINE_REV}
    out = evaluate({"settled": settled, "versions": [{"version": "lgbm-x", "status": "challenger", "params": cur}]})
    assert out["summary"]["lgbm-x"]["n"] == 200 and out["summary"]["lgbm-x"]["vsReference"]["hi95"] < 0
    assert out["decisions"] == []
    champ = evaluate({"settled": settled, "versions": [{"version": "lgbm-x", "status": "challenger", "params": cur},
                                                         {"version": "old-champ", "status": "champion", "params": cur}]})
    assert all(d["to"] != "champion" for d in champ["decisions"])


def _family_rows(n_matches: int, versions: list[str]):
    rows = []
    for i in range(n_matches):
        y = i % 2 == 0
        rows.append({"model_version": "elo-series-v1/k24", "match_id": str(i), "team1_prob": 0.5, "team1_won": y, "created_at": "2026-11-01T00:00:00Z"})
        v = versions[i % len(versions)]  # each version alone sees < 150 matches
        rows.append({"model_version": v, "match_id": str(i), "team1_prob": 0.7 if y else 0.3, "team1_won": y, "created_at": f"2026-11-0{1 + i % len(versions)}T00:00:00Z"})
    return rows


def test_family_promotion_when_versions_rotate():
    vs = ["lgbm-20261101-a", "lgbm-20261102-b", "lgbm-20261103-c"]
    registry = [{"version": v, "family": "lgbm", "status": "retired" if j < 2 else "challenger", "created_at": f"2026-11-0{j + 1}T00:00:00Z",
                 "params": {"rev": PIPELINE_REV}} for j, v in enumerate(vs)]
    payload = {"settled": _family_rows(200, vs), "mlVersions": registry,
               "versions": [{"version": "lgbm-20261103-c", "family": "lgbm", "status": "challenger", "created_at": "2026-11-03T00:00:00Z",
                             "params": {"rev": PIPELINE_REV}}]}
    out = evaluate(payload)
    assert out["summary"]["lgbm-20261103-c"]["n"] < 150
    assert out["familySummary"]["lgbm"]["n"] == 200
    assert out["decisions"] == [{"version": "lgbm-20261103-c", "family": "lgbm", "to": "champion",
                                 "reason": out["decisions"][0]["reason"]}]
    # Not enough family evidence, or a champion already exists: no family promotion.
    few = dict(payload, settled=_family_rows(140, vs))
    assert evaluate(few)["decisions"] == []
    champ = dict(payload, versions=payload["versions"] + [{"version": "logreg-x", "family": "logreg", "status": "champion"}])
    assert all(d.get("family") is None for d in evaluate(champ)["decisions"])


def test_family_series_keeps_first_forecast_per_match():
    from cs2ml.pipeline import family_series
    rows = [{"model_version": "a1", "match_id": "m", "team1_prob": 0.4, "team1_won": True, "created_at": "2026-11-01T00:00:00Z"},
            {"model_version": "a2", "match_id": "m", "team1_prob": 0.8, "team1_won": True, "created_at": "2026-11-02T00:00:00Z"}]
    # The same forecast the ML pick uses (policy p4): the first one recorded.
    assert family_series(rows, {"a1": "lgbm", "a2": "lgbm"}) == {"lgbm": {"m": (0.4, 1)}}


def test_map_features_respect_embargo_and_window():
    from cs2ml.features import MapIndex, _map_feats
    t0 = 1.75e9
    mi = MapIndex([("a", t0 - 2 * DAY, "Nuke", True), ("a", t0 - 3600, "Nuke", False), ("a", t0 - 200 * DAY, "Nuke", False),
                   ("b", t0 - 5 * DAY, "Nuke", False)])
    f = _map_feats(mi, "a", "b", t0)
    # only the 2-day-old map of "a" is visible (inside 90d, outside the 24h embargo)
    assert f[0] == (1 + 2) / (1 + 4) and f[2] == np.log1p(1)


def test_v2_symmetry_includes_new_pairs():
    ms = hist(200)
    X, y, *_ = build(ms)
    X, y = np.array(X, float), np.array(y, float)
    m = make("logreg_v2", {"C": 0.3}).fit(X, y)
    S = symmetrize(X, y)[0][len(X):]
    assert np.allclose(m.predict(X) + m.predict(S), 1.0, atol=1e-9)


def test_vs_market_orients_by_team_ids_and_never_needs_odds_elsewhere():
    from cs2ml.pipeline import vs_market
    series = {"m1": (0.7, 1), "m2": (0.4, 0), "m3": (0.6, 1)}
    team1_of = {"m1": "a", "m2": "c", "m3": "x"}
    market = {"m1": {"team1_id": "a", "team2_id": "b", "p1": 0.6},
              "m2": {"team1_id": "d", "team2_id": "c", "p1": 0.7},   # swapped: forecast team1 is market team2
              "m3": {"team1_id": "y", "team2_id": "z", "p1": 0.5}}   # unknown teams: skipped
    r = vs_market(series, team1_of, market)
    assert r["n"] == 2


def test_oof_calibrator_uses_only_past_rows_and_changes_the_version():
    from cs2ml.pipeline import fit_calibrator
    X, y, *_ = build(hist(200, seed=3))
    X, y = np.array(X, dtype=float), np.array(y, dtype=float)
    cal, p, yy = fit_calibrator("logreg", {"C": 0.3, "calib": "oof"}, X, y)
    n = len(y)
    assert len(p) == len(yy) == n - int(n * 0.6)          # last 40%, every point predicted out of fold
    # Changing a future label never changes an earlier out-of-fold prediction.
    y2 = y.copy(); y2[-1] = 1 - y2[-1]
    _, p2, _ = fit_calibrator("logreg", {"C": 0.3, "calib": "oof"}, X, y2)
    assert np.allclose(p[:-1], p2[:-1])
    _, ph, _ = fit_calibrator("logreg", {"C": 0.3}, X, y)  # holdout keeps the old behaviour
    assert len(ph) == n - int(n * 0.8)
    assert make("logreg", {"C": 0.3, "calib": "oof"}).config_hash() != make("logreg", {"C": 0.3}).config_hash()
    assert make("logreg", {"C": 0.3}).params == {"C": 0.3}


def test_train_gate_uses_validation_and_reports_test(monkeypatch):
    import cs2ml.pipeline as P
    ms = hist(260, seed=5)
    payload = {"finished": [{"id": m.id, "scheduled_at": __import__("datetime").datetime.fromtimestamp(m.at, __import__("datetime").timezone.utc).isoformat(),
                             "team1_id": m.a, "team2_id": m.b, "format": "BO3", "team1_score": int(m.sa), "team2_score": int(m.sb)} for m in ms]}
    monkeypatch.setattr(P, "FAMILIES_TRAINED", ["logreg"])
    monkeypatch.setattr(P, "SCORED_FROM", 0)
    out = P.train(payload, "abcdef1", budget_s=5, trials=1)
    c = out["candidates"][0]
    assert "vsEloValidation" in c["metrics"] and "vsEloTest" in c["metrics"]
    assert c["eligible"] == (c["metrics"]["vsEloValidation"]["mean"] is not None and c["metrics"]["vsEloValidation"]["mean"] < 0)
    assert c["params"]["calib"] == "oof"


def test_evaluate_orients_reference_by_team_ids():
    from cs2ml.pipeline import paired_rows, orient_prob
    mine = {"m": {"team1_prob": 0.7, "team1_won": True, "team1_id": "a", "team2_id": "b"},
            "n": {"team1_prob": 0.6, "team1_won": False, "team1_id": "c", "team2_id": "d"}}
    ref = {"m": {"team1_prob": 0.4, "team1_won": False, "team1_id": "b", "team2_id": "a"},   # swapped
           "n": {"team1_prob": 0.5, "team1_won": False, "team1_id": "c", "team2_id": "x"}}   # other pairing
    assert paired_rows(mine, ref) == [(0.7, 1, 0.6)]
    assert orient_prob(0.3, None, None, "a", "b") == 0.3                                  # legacy rows


def test_fit_mask_drops_fixtures_inside_the_24h_embargo():
    from cs2ml.pipeline import fit_mask, SCORED_FROM
    now = SCORED_FROM + 30 * DAY
    times = np.array([SCORED_FROM - DAY, now - 2 * DAY, now - EMBARGO, now - EMBARGO + 60, now - 3600])
    assert fit_mask(times, now).tolist() == [False, True, True, False, False]


def test_pipeline_revision_changes_new_version_names():
    from cs2ml import models
    a = make("logreg", {"C": 0.3, "calib": "oof"}).config_hash()
    old = models.PIPELINE_REV
    try:
        models.PIPELINE_REV = "r-test"
        assert make("logreg", {"C": 0.3, "calib": "oof"}).config_hash() != a
    finally:
        models.PIPELINE_REV = old


def test_target_map_features_embargoed_from_recording_time():
    from cs2ml.features import MapIndex
    ms = hist()
    now = ms[-1].at + DAY
    tgt = Match("x", now + 20 * 3600, "t1", "t2", "BO3", 0, key_a="t1", key_b="t2")
    base = [("t1", now - 3 * DAY, "Nuke", True), ("t2", now - 3 * DAY, "Nuke", False)]
    late = base + [("t1", now - 10 * 3600, "Nuke", False), ("t1", now - 12 * 3600, "Mirage", False)]
    a = build(ms, targets=[tgt], as_of=now, maps=MapIndex(base))[4][0]
    b = build(ms, targets=[tgt], as_of=now, maps=MapIndex(late))[4][0]
    # maps played < 24h before the recording time never change the forecast's features
    assert a == b


def test_family_gate_decides_only_at_checkpoints_on_first_rows():
    from cs2ml.pipeline import FAMILY_ALPHA, family_gate
    good = [(0.7 if i % 2 == 0 else 0.3, 1 if i % 2 == 0 else 0, 0.5) for i in range(149)]
    assert family_gate(good) is None                     # below the first checkpoint
    g = family_gate(good + [(0.7, 1, 0.5)])
    assert g is not None and g["look"] == 150 and g["n"] == 150 and g["hiAdj"] < 0
    assert FAMILY_ALPHA < 0.025 / 10                     # corrected for 4 families x 3 looks
    # rows after the checkpoint never change the decision taken on the first 150
    bad_tail = [(0.9, 0, 0.5)] * 100
    assert family_gate(good + [(0.7, 1, 0.5)] + bad_tail)["look"] == 150


def test_predict_skips_versions_of_another_pipeline_revision(monkeypatch):
    import datetime as _dt
    import cs2ml.pipeline as P
    ms = hist(120, seed=7)
    now = ms[-1].at + 2 * DAY
    iso = lambda t: _dt.datetime.fromtimestamp(t, _dt.timezone.utc).isoformat()
    payload = {"finished": [{"id": m.id, "scheduled_at": iso(m.at), "team1_id": m.a, "team2_id": m.b, "format": "BO3",
                             "team1_score": int(m.sa), "team2_score": int(m.sb)} for m in ms],
               "upcoming": [{"id": "u1", "scheduled_at": iso(now + 5 * 3600), "team1_id": "t1", "team2_id": "t2", "format": "BO3"}]}
    monkeypatch.setattr(P.time, "time", lambda: now)
    monkeypatch.setattr(P, "SCORED_FROM", 0)
    vs = [{"version": "a", "family": "logreg", "params": {"C": 0.3, "calib": "oof", "rev": PIPELINE_REV}},
          {"version": "b", "family": "logreg", "params": {"C": 0.3, "calib": "oof", "rev": "r1-old"}},
          {"version": "c", "family": "logreg", "params": {"C": 0.3}}]
    rows = P.predict(payload, vs)
    assert {r["model_version"] for r in rows} == {"a"}


def test_late_settlement_never_changes_a_decided_checkpoint():
    from cs2ml.pipeline import family_gate, paired_rows
    mine, ref = {}, {}
    for i in range(160):
        y = i % 2 == 0
        at = f"2026-11-{10 + i // 24:02d}T{i % 24:02d}:00:00Z"
        mine[f"m{i:03d}"] = {"team1_prob": 0.7 if y else 0.3, "team1_won": y, "created_at": at, "settled_at": at}
        ref[f"m{i:03d}"] = {"team1_prob": 0.5, "team1_won": y, "settled_at": at}
    g1 = family_gate(paired_rows(mine, ref))
    # forecast recorded before everything else, but its result is known only after the 150th pair
    late = dict(mine, a000={"team1_prob": 0.95, "team1_won": False, "created_at": "2026-11-01T00:00:00Z", "settled_at": "2026-12-30T00:00:00Z"})
    lref = dict(ref, a000={"team1_prob": 0.5, "team1_won": False, "settled_at": "2026-11-02T00:00:00Z"})
    g2 = family_gate(paired_rows(late, lref))
    assert g1 is not None and g2 is not None and g1["look"] == g2["look"] == 150 and g1["hiAdj"] == g2["hiAdj"]


def test_family_record_counts_only_the_current_pipeline_revision():
    """Mixed revisions (quant review round 2): r2 forecasts never count toward the r3 family
    record, so the 150/300/450 checkpoints restart at the first r3 forecast."""
    old_vs, new_vs = ["lgbm-20261101-a", "lgbm-20261102-b"], ["lgbm-20261110-c", "lgbm-20261111-d"]
    registry = ([{"version": v, "family": "lgbm", "status": "retired", "created_at": "2026-11-01T00:00:00Z", "params": {"rev": "r2-old"}} for v in old_vs]
                + [{"version": v, "family": "lgbm", "status": "retired" if v.endswith("c") else "challenger", "created_at": "2026-11-10T00:00:00Z",
                    "params": {"rev": PIPELINE_REV}} for v in new_vs])
    active = [{"version": "lgbm-20261111-d", "family": "lgbm", "status": "challenger", "created_at": "2026-11-11T00:00:00Z", "params": {"rev": PIPELINE_REV}}]
    rows = []
    for i in range(260):
        y = i % 2 == 0
        at = f"2026-11-{1 + i // 20:02d}T{i % 20:02d}:00:00Z"
        rows.append({"model_version": "elo-series-v1/k24", "match_id": f"m{i:03d}", "team1_prob": 0.5, "team1_won": y, "created_at": at, "settled_at": at})
        # 200 strong r2 forecasts, then only 60 r3 ones
        v = old_vs[i % 2] if i < 200 else new_vs[i % 2]
        rows.append({"model_version": v, "match_id": f"m{i:03d}", "team1_prob": 0.7 if y else 0.3, "team1_won": y, "created_at": at, "settled_at": at})
    out = evaluate({"settled": rows, "mlVersions": registry, "versions": active})
    fam = out["familySummary"]["lgbm"]
    assert fam["n"] == 60 and fam["rev"] == PIPELINE_REV and fam["excludedOtherRev"] == 200
    assert fam["gate"]["look"] is None and out["decisions"] == []
    # With every forecast under r3 the same record reaches the first checkpoint and promotes.
    same = [dict(r, params=None) for r in registry]
    for r in same:
        r["params"] = {"rev": PIPELINE_REV}
    ok = evaluate({"settled": rows, "mlVersions": same, "versions": active})
    assert ok["familySummary"]["lgbm"]["n"] == 260
    assert ok["decisions"] and ok["decisions"][0]["family"] == "lgbm" and ok["familySummary"]["lgbm"]["gate"]["look"] == 150
    # A registry without params (legacy payload) never counts: fail closed.
    legacy = evaluate({"settled": rows, "mlVersions": [{k: v for k, v in r.items() if k != "params"} for r in registry], "versions": active})
    assert legacy["familySummary"] == {"_skipped": "registro sem params.rev"} and legacy["decisions"] == []


def test_empty_family_evaluation_records_why():
    """An evaluation that can count nothing writes the reason instead of `{}` (which looked like
    "no settled forecasts yet" in the admin panel and in ml_runs)."""
    rows = [{"model_version": "elo-series-v1/k24", "match_id": "m", "team1_prob": 0.5, "team1_won": True},
            {"model_version": "lgbm-a", "match_id": "m", "team1_prob": 0.7, "team1_won": True}]
    no_rev = [{"version": "lgbm-a", "family": "lgbm", "status": "challenger", "params": {}}]
    assert evaluate({"settled": rows, "mlVersions": no_rev, "versions": no_rev})["familySummary"] == {"_skipped": "registro sem params.rev"}
    old_rev = [dict(no_rev[0], params={"rev": "r2-old"})]
    assert evaluate({"settled": rows, "mlVersions": old_rev, "versions": old_rev})["familySummary"] == {"_skipped": f"nenhuma versão da revisão {PIPELINE_REV}"}
    assert evaluate({"settled": rows, "versions": no_rev})["familySummary"] == {"_skipped": "registro vazio"}
    cur = [dict(no_rev[0], params={"rev": PIPELINE_REV})]
    assert "_skipped" not in evaluate({"settled": rows, "mlVersions": cur, "versions": cur})["familySummary"]


def test_family_gate_uses_20000_resamples_and_is_stable_across_seeds():
    import time as _t
    from cs2ml.pipeline import FAMILY_B, family_gate
    rng = np.random.default_rng(3)
    pairs = []
    for _ in range(150):
        y = int(rng.random() < 0.5)
        q = float(np.clip(0.5 + rng.normal(0, 0.12), 0.05, 0.95))
        edge = 0.07 if y else -0.07
        pairs.append((float(np.clip(q + edge + rng.normal(0, 0.05), 0.02, 0.98)), y, q))
    t0 = _t.time()
    a, b = family_gate(pairs, seed=1), family_gate(pairs, seed=2)
    assert _t.time() - t0 < 10
    assert FAMILY_B == 20_000
    assert a is not None and b is not None and a["B"] == b["B"] == 20_000 and a["look"] == b["look"] == 150
    # Monte Carlo error of the corrected bound is small next to the interval itself.
    assert abs(a["hiAdj"] - b["hiAdj"]) < 0.1 * (a["hi95"] - a["lo95"])
    # Same decision with both seeds on a record that does not pass.
    flat = [(q, y, q) for _, y, q in pairs]
    assert family_gate(flat, seed=1) is None and family_gate(flat, seed=2) is None


def _wf_payload(n=420, seed=9):
    import datetime as dt
    ms = hist(n, seed=seed)
    return {"finished": [{"id": m.id, "scheduled_at": dt.datetime.fromtimestamp(m.at, dt.timezone.utc).isoformat(),
                          "team1_id": m.a, "team2_id": m.b, "format": "BO3", "team1_score": int(m.sa), "team2_score": int(m.sb)} for m in ms]}


def test_walkforward_blocks_are_consecutive_and_cover_the_second_half():
    from cs2ml.walkforward import fold_edges
    blocks = fold_edges(1003, 0.5, 10)
    assert blocks[0][0] == 501 and blocks[-1][1] == 1003 and len(blocks) == 10
    assert all(a[1] == b[0] for a, b in zip(blocks, blocks[1:]))
    assert fold_edges(4, 0.5, 10) == [(2, 3), (3, 4)]  # empty blocks dropped


def test_walkforward_training_rows_stop_24h_before_the_block():
    from cs2ml.walkforward import train_rows
    t = np.array([0.0, 1.0, 2.0, 2.5, 3.0, 3.9, 4.0]) * DAY
    # Block starts at row 6 (day 4.0): rows up to day 3.0 exclusive of the last 24 h -> days < 3.0.
    assert train_rows(t, 6) == 4
    assert train_rows(t, 6, embargo=0.0) == 6
    assert train_rows(t, 1) == 0


def test_walkforward_never_trains_on_the_block_it_forecasts(monkeypatch):
    import cs2ml.pipeline as P
    import cs2ml.walkforward as W
    monkeypatch.setattr(P, "SCORED_FROM", 0)
    seen = []
    real = W._one

    def spy(args):
        family, k, Xtr, ytr, Xte, *_ = args
        seen.append((k, len(ytr), len(Xte)))
        return real(args)

    monkeypatch.setattr(W, "_one", spy)
    out = W.walkforward(_wf_payload(), folds=4, trials=1, workers=1, families=("logreg",), B=200, budget_s=5)
    n = out["rows"]
    assert out["outOfSample"] == n - int(n * 0.5)
    assert [f["test"] for f in out["folds"]] == [s[2] for s in seen]
    # Expanding window: every block is forecast from strictly earlier rows only, more each time.
    starts = [int(n * (0.5 + 0.5 * k / 4)) for k in range(4)]
    assert all(tr <= lo for (_, tr, _), lo in zip(seen, starts))
    assert [s[1] for s in seen] == sorted(s[1] for s in seen)
    m = out["models"]["logreg"]
    assert m["pooled"]["n"] == out["outOfSample"] and len(m["perFold"]) == 4
    assert m["vsElo"]["n"] == out["outOfSample"] and "hiAdj" in m["vsElo"]
    assert m["passes"] == (m["vsElo"]["mean"] < 0 and m["vsElo"]["hiAdj"] < 0)
    assert all(f["params"]["calib"] == "oof" for f in m["perFold"])
    assert "nunca registra" in out["status"]


def test_walkforward_is_deterministic_and_parallel_equals_serial(monkeypatch):
    import cs2ml.pipeline as P
    import cs2ml.walkforward as W
    monkeypatch.setattr(P, "SCORED_FROM", 0)
    a = W.walkforward(_wf_payload(), folds=3, trials=1, workers=1, families=("logreg",), B=200, budget_s=5)
    b = W.walkforward(_wf_payload(), folds=3, trials=1, workers=1, families=("logreg",), B=200, budget_s=5)
    assert a["models"]["logreg"]["vsElo"] == b["models"]["logreg"]["vsElo"]
    assert "walk-forward:" in W.summary(a) and "logreg" in W.summary(a)


def test_roi_costs_and_best_side():
    from cs2ml.roi import bet_value, net_price
    assert net_price(0.5, fee=False) == 0.5
    assert abs(net_price(0.5) - (0.5 + 0.05 * 0.25 + 0.01)) < 1e-12
    side, ev, cost = bet_value(0.7, 0.5, fee=False)
    assert (side, round(ev, 6), cost) == (1, 0.4, 0.5)
    side, ev, _ = bet_value(0.3, 0.5, fee=False)
    assert side == 2 and abs(ev - 0.4) < 1e-9
    # Costs always lower the value of the same bet.
    assert bet_value(0.7, 0.5)[1] < 0.4


def test_roi_simulation_pays_at_the_price_paid_and_never_bets_without_value():
    from cs2ml.roi import simulate
    q, m, y = np.array([0.7, 0.7, 0.52]), np.array([0.5, 0.5, 0.5]), np.array([1.0, 0.0, 1.0])
    r = simulate(q, m, y, "value", 0.03, fee=False)
    # Two bets on team 1 at 0.50 (win +1, loss -1); the third has 4% of value only before costs.
    assert r["bets"] == 3 and abs(r["profit"] - 1.0) < 1e-9 and abs(r["roi"] - 1 / 3) < 1e-5
    assert simulate(q, m, y, "value", 0.03)["bets"] == 2  # with costs the 52% bet has no value left
    assert simulate(q, m, y, "pick", 0.60, fee=False)["bets"] == 2
    assert simulate(np.array([0.5]), np.array([0.5]), np.array([1.0]), "value", 0.03) == {
        "bets": 0, "roi": None, "lo95": None, "hi95": None, "hitRate": None, "profit": 0.0}
    # A model that copies the market never finds value once costs exist.
    mk = np.linspace(0.1, 0.9, 50)
    assert simulate(mk, mk, (mk > 0.5).astype(float), "value", 0.0)["bets"] == 0


def test_roi_report_scores_every_model_on_the_same_priced_fixtures(tmp_path):
    from cs2ml.roi import load_market, roi_report, roi_summary
    f = tmp_path / "m.csv"
    f.write_text("match_id,start,p30,n30,p60,n60,p180,n180,last_p,last_age_s,volume,condition_id\n"
                 "a,1,0.5,9,0.40,9,0.5,9,0.5,1,1,x\nb,1,0.5,9,0.60,2,0.5,9,0.5,1,1,x\nc,1,0.5,9,,0,0.5,9,0.5,1,1,x\nd,1,0.5,9,0.70,5,0.5,9,0.5,1,1,x\n")
    market = load_market(str(f))
    assert market == {"a": 0.40, "d": 0.70}  # too few trades / no price are dropped
    rows = [{"id": "a", "at": 1.0, "y": 1, "elo": 0.5, "lgbm": 0.6}, {"id": "b", "at": 2.0, "y": 0, "elo": 0.5, "lgbm": 0.6},
            {"id": "d", "at": 3.0, "y": 0, "elo": 0.6, "lgbm": 0.9}, {"id": "z", "at": 4.0, "y": 1, "elo": 0.5, "lgbm": 0.5}]
    rep = roi_report(rows, market, ["elo", "lgbm"])
    assert rep["n"] == 2 and rep["models"]["elo"]["metrics"]["n"] == 2 and rep["models"]["lgbm"]["metrics"]["n"] == 2
    assert rep["market"]["metrics"]["n"] == 2
    v = rep["models"]["lgbm"]["value3"]
    assert v["bets"] == 2 and v["hitRate"] == 0.5
    assert rep["models"]["lgbm"]["passes"] == (v["roi"] > 0 and v["lo95"] > 0)
    assert "ROI fora da amostra: 2 jogos" in roi_summary(rep)
    assert roi_report(rows, {}, ["elo"]) == {"n": 0}


def test_walkforward_joins_prices_only_after_the_forecasts_exist(monkeypatch, tmp_path):
    import cs2ml.pipeline as P
    import cs2ml.walkforward as W
    monkeypatch.setattr(P, "SCORED_FROM", 0)
    payload = _wf_payload()
    plain = W.walkforward(payload, folds=3, trials=1, workers=1, families=("logreg",), B=200, budget_s=5)
    ids = [r["id"] for r in plain["predictions"]]
    assert len(ids) == plain["outOfSample"] and len(set(ids)) == len(ids)
    f = tmp_path / "m.csv"
    f.write_text("match_id,start,p30,n30,p60,n60,p180,n180,last_p,last_age_s,volume,condition_id\n" +
                 "".join(f"{i},1,0.5,9,0.55,9,0.5,9,0.5,1,1,x\n" for i in ids[:40]))
    priced = W.walkforward(payload, folds=3, trials=1, workers=1, families=("logreg",), B=200, budget_s=5, market_path=str(f))
    # The forecasts are identical with or without the price file: odds never reach a model.
    assert priced["predictions"] == plain["predictions"]
    assert priced["market"]["n"] == 40 and "ROI fora da amostra" in W.summary(priced)


# ---- heavy search (features_v3 / search): no leakage, mirror symmetry, checkpoints

def _extra(ms, mid):
    from cs2ml.features_v3 import build_extra
    X, names = build_extra(ms)
    order = [m.id for m in sorted(ms, key=lambda m: (m.at, m.id))]
    return X[order.index(mid)], names


def test_v3_features_never_see_the_own_result_the_embargo_or_the_future():
    ms = hist(120, seed=4)
    target = ms[80]
    base, names = _extra(ms, target.id)
    assert len(base) == len(names) == len(set(names))
    flipped = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa) if m.id == target.id else m for m in ms]
    assert _extra(flipped, target.id)[0] == base
    late = [m for m in ms if target.at - EMBARGO < m.at < target.at]
    assert late, "fixture must have games inside the embargo"
    changed = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa) if m in late else m for m in ms]
    assert _extra(changed, target.id)[0] == base
    assert _extra(ms[:81], target.id)[0] == base  # later games do not exist yet
    # An older visible result does change the row (the check above is not vacuous).
    old = next(m for m in ms if m.at + EMBARGO <= target.at and target.a in (m.a, m.b))
    moved = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa) if m.id == old.id else m for m in ms]
    assert _extra(moved, target.id)[0] != base


def test_v3_mirror_swaps_pairs_flips_probabilities_and_negates_differences():
    from cs2ml.features import swap
    from cs2ml.features_v3 import build_extra, swap_matrix
    ms = hist(90, seed=6)
    X, names = build_extra(ms)
    Xs, _ = build_extra([swap(m) for m in ms])
    assert np.allclose(swap_matrix(np.array(X), names), np.array(Xs), atol=1e-9)
    # The base columns that are differences without the `_d` suffix are negated too.
    base_names = list(FEATURE_NAMES)
    B = np.array(build(ms)[0])
    Bs = np.array(build([swap(m) for m in ms])[0])
    assert np.allclose(swap_matrix(B, base_names), Bs, atol=1e-9)


def test_search_resumes_without_repeating_and_never_reads_the_locked_rows_before_final(monkeypatch, tmp_path):
    import cs2ml.search as S
    monkeypatch.setenv("SEARCH_LGBM_TRIALS", "1")
    payload = _wf_payload(700, seed=8)
    seen = []
    real = S._run

    def spy(exp):
        seen.append((exp["id"], max(b[1] for b in exp["blocks"]), exp.get("calibrate")))
        return real(exp)

    monkeypatch.setattr(S, "_run", spy)
    # Block 1: a zero-length block stops before any experiment runs.
    st = S.run_search(payload, str(tmp_path), workers=1, families=("logreg",), scored_from=0, block_s=0)
    assert st["status"] == "running" and st["results"] == {} and "final" not in st
    # Block 2 does the whole search; block 3 finds it done and runs nothing.
    st = S.run_search(payload, str(tmp_path), workers=1, families=("logreg",), scored_from=0)
    assert st["status"] == "done" and st["blocks"] == 2 and st["stoppedBy"] == "busca completa"
    lock = st["data"]["dev"]
    search_runs = [x for x in seen if not x[2]]
    assert search_runs and all(hi <= lock for _, hi, _ in search_runs)          # the search never touches the locked rows
    assert all(hi > lock for _, hi, c in seen if c)                               # only FINAL reads them
    assert len({i for i, *_ in seen}) == len(seen)                                # nothing ran twice
    n = len(seen)
    again = S.run_search(payload, str(tmp_path), workers=1, families=("logreg",), scored_from=0)
    assert again["status"] == "done" and len(seen) == n
    f = st["final"]
    assert f["n"] == st["data"]["locked"] and {"elo", "logreg_v1", "lgbm_v1", "logreg_v3"} <= set(f["models"])
    assert f["models"]["logreg_v3"]["passes"] == (f["models"]["logreg_v3"]["vsReference"]["mean"] < 0 and f["models"]["logreg_v3"]["vsReference"]["hiAdj"] < 0)
    assert set(st["audit"]) == {"busca", "trancada"} and "PARTE TRANCADA" in S.summary(st)
    assert "results" not in S.report(st)


def test_search_total_budget_ends_the_search_and_still_reads_the_locked_rows_once(monkeypatch, tmp_path):
    import cs2ml.search as S
    monkeypatch.setenv("SEARCH_LGBM_TRIALS", "1")
    st = S.run_search(_wf_payload(700, seed=8), str(tmp_path), workers=1, families=("logreg",), scored_from=0, total_s=0)
    assert st["status"] == "done" and st["stoppedBy"] == "limite total de tempo"
    assert st["final"]["n"] == st["data"]["locked"] and "logreg_v3" not in st["final"]["models"]


def test_machine_snapshot_reports_what_the_runner_exposes():
    from cs2ml.search import machine_snapshot
    s = machine_snapshot()
    assert s["cpus"] >= 1 and "memAvailableMb" in s and "gpu" in s and "cpuTempC" in s


def _market_case(n=1600, info=0.6, seed=3):
    from cs2ml.market import correction
    rng = np.random.default_rng(seed)
    at = np.sort(rng.uniform(0, 45 * 86400, n))
    a, b = rng.normal(0, 0.8, n), rng.normal(0, 0.5, n)       # what the market knows / what only the model knows
    truth = 1 / (1 + np.exp(-(a + info * b)))
    y = (rng.uniform(size=n) < truth).astype(float)
    m = 1 / (1 + np.exp(-a))
    models = {"lgbm": 1 / (1 + np.exp(-(0.7 * a + b))), "elo": 1 / (1 + np.exp(-(0.5 * a + rng.normal(0, 0.5, n))))}
    return correction, at, y, m, models


def test_market_correction_finds_real_information_and_ignores_noise():
    correction, at, y, m, models = _market_case()
    rep = correction(at, y, m, models, B=2000)
    c = rep["candidates"]["mercado+lgbm"]
    assert rep["locked"] == len(y) - int(len(y) * 0.6)
    assert c["coef"][1] > 0.2 and c["vsMarket"]["mean"] < 0          # the model's own information is used
    assert set(c["value3"]) == {"todas", "favorito", "underdog"}
    assert c["value3"]["todas"]["bets"] == c["value3"]["favorito"]["bets"] + c["value3"]["underdog"]["bets"]
    correction, at, y, m, models = _market_case(info=0.0)
    rep = correction(at, y, m, models, B=2000)
    assert not any(c["passes"] for c in rep["candidates"].values())   # nothing to add = nothing passes


def test_market_correction_never_reads_the_locked_results_and_mirrors():
    from cs2ml.market import design
    correction, at, y, m, models = _market_case(n=900)
    base = correction(at, y, m, models, B=500)
    cut = int(len(y) * 0.6)
    y2 = y.copy(); y2[cut:] = 1 - y2[cut:]
    flipped = correction(at, y2, m, models, B=500)
    for k in base["candidates"]:
        assert base["candidates"][k]["coef"] == flipped["candidates"][k]["coef"]
        assert base["candidates"][k]["trainRows"] <= cut
    X = design(m, models, ("lgbm", "elo"))
    Xs = design(1 - m, {k: 1 - v for k, v in models.items()}, ("lgbm", "elo"))
    assert np.allclose(X, -Xs)


def test_market_run_end_to_end_on_a_small_history(tmp_path):
    from cs2ml import data as D
    from cs2ml.market import run, summary
    payload = _wf_payload(n=900)
    hist = D.finished(payload)
    rng = np.random.default_rng(1)
    path = tmp_path / "m.csv"
    rows = ["match_id,start,p30,n30,p60,n60,p180,n180,last_p,last_age_s,volume,condition_id"]
    for h in hist[-420:]:
        p = float(np.clip(rng.uniform(0.2, 0.8), 0.02, 0.98))
        rows.append(f"{h.id},0,{p},9,{p},9,{p},9,{p},10,100,0x0")
    path.write_text("\n".join(rows))
    rep = run(payload, str(path), folds=2, trials=2, workers=1, budget_s=5, B=200)
    assert rep["n"] >= 300 and rep["locked"] == rep["n"] - int(rep["n"] * 0.6)
    assert set(rep["candidates"]) == {"mercado_recalibrado", "mercado+lgbm", "mercado+todos"}
    assert "mercado+modelo" in summary(rep)


# ---- FACEIT player statistics (research) ----

def _faceit_world(n_matches=900, seed=5):
    """Teams of 5 players with a latent skill; each match = one map whose winner and per-player
    kills follow that skill. Returns (FACEIT rows, list of (pair, start, team1 won))."""
    rng = np.random.default_rng(seed)
    teams = {f"Team {i}": [f"p{i}-{j}" for j in range(5)] for i in range(24)}
    skill = {p: rng.normal(0, 1) for ps in teams.values() for p in ps}
    names = list(teams)
    rows, truth = [], []
    for k in range(n_matches):
        a, b = rng.choice(len(names), 2, replace=False)
        na, nb = names[a], names[b]
        sa, sb = np.mean([skill[p] for p in teams[na]]), np.mean([skill[p] for p in teams[nb]])
        a_won = rng.uniform() < 1 / (1 + np.exp(-1.2 * (sa - sb)))
        at = 1_700_000_000 + k * 6 * 3600
        players = {}
        for f, name in ((1, na), (2, nb)):
            for p in teams[name]:
                kills = max(1, int(round(15 + 4 * skill[p] + rng.normal(0, 3))))
                players[p] = {"player_id": p, "player_stats": {"Kills": str(kills), "Deaths": str(max(1, int(round(15 - 2 * skill[p] + rng.normal(0, 3))))), "ADR": str(round(75 + 8 * skill[p], 1))}}
        stats = {"rounds": [{"round_stats": {"Map": "de_mirage", "Rounds": "22"}, "teams": [
            {"team_id": "f-" + na, "team_stats": {"Final Score": "13" if a_won else "9"}, "players": [players[p] for p in teams[na]]},
            {"team_id": "f-" + nb, "team_stats": {"Final Score": "9" if a_won else "13"}, "players": [players[p] for p in teams[nb]]}]}]}
        match = {"match_id": f"1-{k:05d}", "competition_id": "c", "competition_name": "S55 EU Advanced - Regular Season", "status": "FINISHED",
                 "started_at": at, "finished_at": at + 3600, "best_of": 1, "results": {"winner": "faction1" if a_won else "faction2"},
                 "teams": {"faction1": {"faction_id": "f-" + na, "name": na, "roster": [{"player_id": p} for p in teams[na]]},
                           "faction2": {"faction_id": "f-" + nb, "name": nb, "roster": [{"player_id": p} for p in teams[nb]]}}}
        rows.append((match, stats))
        truth.append((na, nb, at, a_won))
    return rows, truth


def test_faceit_rules_and_compact_row():
    from cs2ml.players import compact, team_key, wanted_championship
    assert wanted_championship("S59 EU Advanced - Regular Season") and wanted_championship("EU ECL S52 Cup 11 - Playoffs")
    assert not wanted_championship("S59 EU Open10 A - Regular Season") and not wanted_championship("S41 EU Advanced - Playoffs")
    assert not wanted_championship("ESL Impact Cash Cup") and team_key("Team Vitality Esports") == "vitality" and team_key("ENRAGE") == "enrage"
    (match, stats), _ = _faceit_world(1)[0][0], None
    row = compact(match, stats)
    assert row["id"] == "1-00000" and len(row["maps"]) == 1 and row["maps"][0]["rounds"] == 22
    one = next(iter(row["maps"][0]["p"].values()))
    assert one["f"] in (1, 2) and one["k"] > 0 and one["adr"] is not None and one["fk"] is None
    assert compact(match, None)["maps"] == []  # a match without statistics is kept, empty


def test_faceit_collect_resumes_without_repeating(tmp_path):
    from cs2ml.players import collect, read_rows
    world, _ = _faceit_world(130)

    class Fake:
        def __init__(self): self.requests, self.asked = 0, []
        def get(self, path):
            self.requests += 1; self.asked.append(path)
            if path.startswith("/organizers/"):
                off = int(path.split("offset=")[1].split("&")[0])
                items = [{"championship_id": "c-adv", "name": "S55 EU Advanced - Regular Season", "status": "finished"},
                         {"championship_id": "c-open", "name": "S55 EU Open10 A - Regular Season", "status": "finished"}] if off == 0 else []
                return 200, {"items": items}
            if path.startswith("/championships/c-adv/matches"):
                off = int(path.split("offset=")[1].split("&")[0])
                return 200, {"items": [m for m, _ in world[off:off + 100]]}
            if path.endswith("/stats"):
                mid = path.split("/")[2]
                return 200, next(s for m, s in world if m["match_id"] == mid)
            return 404, None
    clock = iter(range(0, 10_000_000, 1))
    a = Fake()
    s1 = collect(str(tmp_path), a, budget_s=100, clock=lambda: next(clock))  # runs out of time mid-way
    assert s1["status"] == "running" and 0 < len(read_rows(str(tmp_path))) < 130
    b = Fake()
    s2 = collect(str(tmp_path), b, budget_s=10**9)
    rows = read_rows(str(tmp_path))
    assert s2["status"] == "collected" and len(rows) == 130 and len({r["id"] for r in rows}) == 130
    assert not any("c-open" in p for p in a.asked + b.asked)
    fetched = [p for p in a.asked + b.asked if p.endswith("/stats")]
    assert len(fetched) == len(set(fetched)) == 130
    assert collect(str(tmp_path), Fake(), budget_s=10)["status"] == "collected"

    class Down:
        requests = 0
        def get(self, path): return 0, None
    assert collect(str(tmp_path / "other"), Down(), budget_s=100)["status"] == "stalled"


def test_faceit_form_is_as_of_and_adds_information():
    from cs2ml.players import FEATURES, asof_features, compact, link, stack_test, team_key
    world, truth = _faceit_world(900)
    rows = [compact(m, s) for m, s in world]
    feats = asof_features(rows)
    # No leakage: changing a LATER match never changes an earlier match's features.
    late = json.loads(json.dumps(rows))
    for mp in late[-1]["maps"]:
        for s in mp["p"].values():
            s["k"] = 99.0
    again = asof_features(late)
    assert all(feats[r["id"]]["f"] == again[r["id"]]["f"] for r in rows)
    assert feats[rows[0]["id"]]["f"] is None and feats[rows[-1]["id"]]["f"] is not None
    # A match's own statistics are never in its own features (24 h embargo).
    own = json.loads(json.dumps(rows))
    for s in own[500]["maps"][0]["p"].values():
        s["k"] = 99.0
    assert asof_features(own)[rows[500]["id"]]["f"] == feats[rows[500]["id"]]["f"]

    class M:  # our fixture, teams in the OPPOSITE order of the FACEIT match
        def __init__(self, i, na, nb, at): self.id, self.key_a, self.key_b, self.at = f"m{i}", team_key(nb), team_key(na), at + 600
    fixtures = [M(i, na, nb, at) for i, (na, nb, at, _) in enumerate(truth)]
    linked = link(fixtures, feats)
    assert 850 <= len(linked) < 900  # the same two teams twice within 24 h is ambiguous: left out
    use = [i for i in range(900) if f"m{i}" in linked and linked[f"m{i}"]["f"] is not None]
    last = use[-1]
    assert linked[f"m{last}"]["f"] == {k: -v for k, v in feats[rows[last]["id"]]["f"].items()}  # oriented to OUR team 1
    at = np.array([truth[i][2] for i in use], dtype=float)
    y = np.array([0.0 if truth[i][3] else 1.0 for i in use])            # our team 1 is their team 2
    F = np.array([[linked[f"m{i}"]["f"][k] for k in FEATURES] for i in use])
    rep = stack_test(at, y, np.full(len(use), 0.5), F, B=1000)
    assert rep["com_jogadores"]["vsBase"]["mean"] < -0.01 and rep["passes"]
    noise = stack_test(at, y, np.full(len(use), 0.5), np.random.default_rng(1).normal(size=F.shape), B=1000)
    assert not noise["passes"]


def test_faceit_league_competitions_are_found_in_player_history(tmp_path):
    from cs2ml.players import SEEDS, collect, read_rows
    world, _ = _faceit_world(60)
    seed = next(iter(SEEDS))

    class Fake:
        requests = 0
        def __init__(self): self.asked = []
        def get(self, path):
            self.asked.append(path)
            if path.startswith("/organizers/"):
                return 200, {"items": []}
            if path.startswith(f"/championships/{seed}/matches"):
                return 200, {"items": [m for m, _ in world[:20]] if "offset=0&" in path else []}
            if path.startswith("/championships/old-season/matches"):
                return 200, {"items": [m for m, _ in world[20:60]] if "offset=0&" in path else []}
            if "/history?" in path:
                return 200, {"items": [{"competition_id": "old-season", "competition_name": "S55 EU Advanced Central - Regular Season", "started_at": 1_750_000_000},
                                       {"competition_id": "pug", "competition_name": "CS2 5v5", "started_at": 1_750_000_000},
                                       {"competition_id": "open", "competition_name": "S55 EU Open10 A - Regular Season", "started_at": 1_750_000_000}]}
            if path.endswith("/stats"):
                return 200, next(s for m, s in world if m["match_id"] == path.split("/")[2])
            return 404, None
    f = Fake()
    state = collect(str(tmp_path), f, budget_s=10**9)
    assert state["status"] == "collected" and "old-season" in state["champs"] and "pug" not in state["champs"] and "open" not in state["champs"]
    assert len(read_rows(str(tmp_path))) == 60
    assert all(o == -1 for o in state["players"].values()) and len(state["players"]) > 10


def test_player_form_in_model_runs_and_compares_on_the_same_rows():
    from cs2ml import data as D
    from cs2ml.players import FEATURES, train_summary, train_test
    payload = _wf_payload(n=900)
    hist = D.finished(payload)
    rng = np.random.default_rng(2)
    linked = {m.id: {"f": {k: float(rng.normal()) for k in FEATURES}} for m in hist[-600:]}
    rep = train_test(payload, "", folds=2, trials=2, workers=1, B=200, linked=linked, budget_s=5)
    assert rep["tested"] >= 400 and rep["locked"]["n"] == rep["tested"] - int(rep["tested"] * 0.7)
    assert rep["locked"]["base"]["n"] == rep["locked"]["jogadores"]["n"] and not rep["passes"]  # noise never passes
    assert "jogadores no modelo" in train_summary(rep)
    assert train_test(payload, "", linked={}, workers=1)["status"].startswith("poucos")


def test_player_form_prospective_rows_and_refresh(tmp_path):
    from cs2ml import data as D
    from cs2ml.players import LIVE_BASE, LIVE_PLAYERS, compact, current_form, prospective, refresh, team_key
    payload = _wf_payload(n=700)
    payload["teamKeys"] = {t: team_key(t) for r in payload["finished"] for t in (r["team1_id"], r["team2_id"])}
    hist = D.finished(payload)
    now = hist[-1].at + 3 * 86400
    # FACEIT rows for our teams: every team of the last fixtures played recently with a fixed roster.
    keys = sorted({k for m in hist[-200:] for k in (m.key_a, m.key_b)})
    world = []
    rng = np.random.default_rng(4)
    for n in range(260):
        a, b = rng.choice(len(keys), 2, replace=False)
        at = now - (260 - n) * 6 * 3600
        ps = {}
        teams = []
        for key in (keys[a], keys[b]):
            roster = [f"{key}-{j}" for j in range(5)]
            teams.append({"team_id": "f-" + key, "team_stats": {"Final Score": "13"}, "players": [
                {"player_id": p, "player_stats": {"Kills": str(int(rng.integers(8, 25))), "Deaths": str(int(rng.integers(8, 25))), "ADR": "75.0"}} for p in roster]})
        match = {"match_id": f"1-{n:04d}", "competition_name": "S59 EU Advanced Central - Regular Season", "status": "FINISHED", "started_at": at, "finished_at": at + 3600,
                 "teams": {"faction1": {"faction_id": "f-" + keys[a], "name": keys[a], "roster": [{"player_id": f"{keys[a]}-{j}"} for j in range(5)]},
                           "faction2": {"faction_id": "f-" + keys[b], "name": keys[b], "roster": [{"player_id": f"{keys[b]}-{j}"} for j in range(5)]}}}
        world.append(compact(match, {"rounds": [{"round_stats": {"Map": "de_nuke", "Rounds": "22"}, "teams": teams}]}))
    cur = current_form(world, now)
    assert len(cur) > 5 and all(team_key(k) == k for k in cur)
    # The newest match is inside the 24 h embargo: its statistics are not in the form yet.
    late = json.loads(json.dumps(world))
    for s in late[-1]["maps"][0]["p"].values():
        s["k"] = 99.0
    assert current_form(late, now) == cur
    a, b = [k for k in keys if k in cur][:2]
    ta, tb = next(m for m in hist if m.key_a == a or m.key_b == a), next(m for m in hist if m.key_a == b or m.key_b == b)
    ida, idb = (ta.a if ta.key_a == a else ta.b), (tb.a if tb.key_a == b else tb.b)
    payload["upcoming"] = [{"id": "up-1", "scheduled_at": D.dt.datetime.fromtimestamp(now + 5 * 3600, D.dt.timezone.utc).isoformat(), "format": "BO3",
                            "team1_id": ida, "team2_id": idb, "tier": "c"}]
    rows = prospective(payload, "", now=now, trials=2, rows=world, budget_s=5)
    assert {r["model_version"] for r in rows} == {LIVE_PLAYERS, LIVE_BASE} and len(rows) == 2
    assert all(r["match_id"] == "up-1" and 0 < r["team1_prob"] < 1 for r in rows)
    payload["recorded"] = [{"match_id": "up-1", "model_version": LIVE_PLAYERS}]
    assert prospective(payload, "", now=now, trials=2, rows=world, budget_s=5) == []  # already recorded: nothing to do

    # refresh: only current-season league competitions, only new finished matches.
    state = {"id": "x", "status": "done", "orgOffset": 0, "orgDone": True, "blocks": 1, "requests": 0, "matches": 0, "notes": [],
             "champs": {"new": {"name": "S59 EU Advanced Central - Regular Season", "offset": 100, "done": True},
                        "old": {"name": "ESEA S50 EU Advanced Central - Regular Season", "offset": 0, "done": True},
                        "qual": {"name": "ESEA League EU Advanced S59 Qualifier", "offset": 0, "done": True}}}
    (tmp_path / "state.json").write_text(json.dumps(state))
    raw = [{"match_id": f"n-{i}", "status": "FINISHED", "teams": {}} for i in range(3)] + [{"match_id": "live", "status": "ONGOING", "teams": {}}]

    class Fake:
        def __init__(self): self.asked = []
        def get(self, path):
            self.asked.append(path)
            if path.startswith("/championships/new/"):
                return 200, {"items": raw if "offset=0&" in path else []}
            return (404, None) if path.endswith("/stats") else (200, {"items": []})
    f = Fake()
    r = refresh(str(tmp_path), f)
    assert r["added"] == 3 and r["season"] == 59 and not any("/old/" in p or "/qual/" in p for p in f.asked)
    assert refresh(str(tmp_path), Fake())["added"] == 0


def test_predict_sends_the_identity_it_computed_for(monkeypatch):
    """Audit A2: each forecast carries the pair/format/kickoff of ITS dataset, so the server can
    orient a later slot swap instead of pasting P(team1) on the new team1."""
    import datetime as _dt
    import cs2ml.pipeline as P
    ms = hist(120, seed=7)
    now = ms[-1].at + 2 * DAY
    iso = lambda t: _dt.datetime.fromtimestamp(t, _dt.timezone.utc).isoformat()
    payload = {"finished": [{"id": m.id, "scheduled_at": iso(m.at), "team1_id": m.a, "team2_id": m.b, "format": "BO3",
                             "team1_score": int(m.sa), "team2_score": int(m.sb)} for m in ms],
               "upcoming": [{"id": "u1", "scheduled_at": iso(now + 5 * 3600), "team1_id": "t1", "team2_id": "t2", "format": "BO1"}]}
    monkeypatch.setattr(P.time, "time", lambda: now)
    monkeypatch.setattr(P, "SCORED_FROM", 0)
    rows = P.predict(payload, [{"version": "a", "family": "logreg", "params": {"C": 0.3, "calib": "oof", "rev": PIPELINE_REV}}])
    assert len(rows) == 1
    s = rows[0]["snapshot"]
    assert (s["team1_id"], s["team2_id"], s["format"]) == ("t1", "t2", "BO1")
    assert _dt.datetime.fromisoformat(s["scheduled_at"]).timestamp() == now + 5 * 3600
    assert _dt.datetime.fromisoformat(rows[0]["data_cutoff_at"]).timestamp() < now + 5 * 3600


def test_calibrator_is_symmetric_and_never_maps_opposite_sides_to_the_same_value():
    """Audit A4: the old Platt fit could return 0.70 for p=0.60 AND for p=0.40 (intercept)."""
    import numpy as np
    from cs2ml.models import Calibrator
    rng = np.random.default_rng(3)
    p = rng.uniform(0.2, 0.8, 600)
    y = (rng.uniform(size=600) < 0.75).astype(float)   # slot-1 heavy labels: what fed the old intercept
    c = Calibrator().fit(p, y)
    assert c.b == 0.0 and c.a >= 0
    for v in (0.6, 0.55, 0.9):
        assert abs(c(np.array([v]))[0] + c(np.array([1 - v]))[0] - 1) < 1e-12
    assert c(np.array([0.6]))[0] >= 0.5 >= c(np.array([0.4]))[0]


def test_calibrator_keeps_the_slope_only_when_it_helps():
    import numpy as np
    from cs2ml.models import Calibrator
    rng = np.random.default_rng(5)
    true = rng.uniform(0.1, 0.9, 2000)
    y = (rng.uniform(size=2000) < true).astype(float)
    over = 1 / (1 + np.exp(-2.5 * np.log(true / (1 - true))))   # overconfident model
    c = Calibrator().fit(over, y)
    assert c.choice == "symmetric_slope" and 0.25 < c.a < 0.6
    assert Calibrator().fit(true, y).choice in ("identity", "symmetric_slope")


def test_predict_payload_is_complementary_when_the_slots_are_swapped(monkeypatch):
    """Final predict payload (model + calibrator): (t1, t2) and (t2, t1) sum to 1."""
    import datetime as _dt
    import cs2ml.pipeline as P
    ms = hist(160, seed=11)
    now = ms[-1].at + 2 * DAY
    iso = lambda t: _dt.datetime.fromtimestamp(t, _dt.timezone.utc).isoformat()
    fin = [{"id": m.id, "scheduled_at": iso(m.at), "team1_id": m.a, "team2_id": m.b, "format": "BO3",
            "team1_score": int(m.sa), "team2_score": int(m.sb)} for m in ms]
    a, b = ms[-1].a, ms[-1].b
    up = [{"id": "u1", "scheduled_at": iso(now + 5 * 3600), "team1_id": a, "team2_id": b, "format": "BO3"},
          {"id": "u2", "scheduled_at": iso(now + 5 * 3600), "team1_id": b, "team2_id": a, "format": "BO3"}]
    monkeypatch.setattr(P.time, "time", lambda: now)
    monkeypatch.setattr(P, "SCORED_FROM", 0)
    for fam in ("logreg", "lgbm"):
        params = {"calib": "oof", "rev": PIPELINE_REV, **({"C": 0.3} if fam == "logreg" else {"num_boost_round": 40})}
        rows = {r["match_id"]: r["team1_prob"] for r in P.predict({"finished": fin, "upcoming": up}, [{"version": fam, "family": fam, "params": params}])}
        assert abs(rows["u1"] + rows["u2"] - 1) < 2e-6, (fam, rows)


def test_champion_elo_twin_matches_the_shared_parity_fixture():
    """Audit A6: same numbers as the TS champion (src/lib/engine/elo-parity.test.ts reads this file)."""
    import datetime as _dt, json, os
    from cs2ml.features import Match, champion_elo
    d = json.load(open(os.path.join(os.path.dirname(__file__), "data", "elo_parity.json")))
    ts = lambda s: _dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    hist = [Match(r["id"], ts(r["scheduled_at"]), r["team1_id"], r["team2_id"], r["format"], None, r["team1_score"], r["team2_score"]) for r in d["history"]]
    tg = [Match(r["id"], ts(r["scheduled_at"]), r["team1_id"], r["team2_id"], r["format"], None) for r in d["targets"]]
    h, t = champion_elo(hist, tg, as_of=ts(d["asOf"]))
    for k, v in d["expectedTargets"].items():
        assert abs(t[k] - v) < 1e-12
    for k, v in d["expectedHistory"].items():
        assert abs(h[k] - v) < 1e-12
