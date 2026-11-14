"""Re-audit item 20 (2026-11-14): the Contextual/Critical/Final shadow hypothesis."""
import datetime as dt

import numpy as np

from cs2ml.contextual import CAP, CONTEXT_NAMES, CRITIC_NAMES, VARIANTS, design, fit_correction, predict_final, study
from cs2ml.features import EMBARGO, FEATURE_NAMES, Match, build, swap

DAY = 86400.0
T0 = 1.79e9


def hist(n=300, seed=2):
    rng = np.random.default_rng(seed)
    teams = [f"t{i}" for i in range(8)]
    out = []
    for i in range(n):
        a, b = rng.choice(teams, 2, replace=False)
        win = rng.random() < 0.5 + 0.06 * (int(a[1:]) - int(b[1:]))
        out.append(Match(f"m{i}", T0 + i * DAY * 0.4, str(a), str(b), "BO3", int(rng.integers(-1, 2)), 2 if win else 1, 1 if win else 2, str(a), str(b)))
    return out


def test_every_input_flips_with_the_teams_and_the_final_is_complementary():
    ms = hist()
    t = Match("up", ms[-1].at + 2 * DAY, "t1", "t6", "BO3", 1, 0, 0, "t1", "t6")
    X = build(ms, targets=[t, swap(t)], as_of=ms[-1].at + DAY)[4]
    base = 0.37
    d1, d2 = design(X[0], base), design(X[1], -base)
    for k in CONTEXT_NAMES + CRITIC_NAMES:
        assert abs(d1[k] + d2[k]) < 1e-9, k
    w = np.random.default_rng(1).normal(size=len(d1))
    z1, z2 = np.array([[d1[k] for k in d1]]), np.array([[d2[k] for k in d2]])
    p1, p2 = predict_final(np.array([base]), z1, w), predict_final(np.array([-base]), z2, w)
    assert abs(p1[0] + p2[0] - 1) < 1e-12


def test_a_neutral_context_leaves_the_base_unchanged():
    row = [0.0] * len(FEATURE_NAMES)
    for n, v in {"form10_a": 0.6, "form10_b": 0.6, "recent90_a": 5, "recent90_b": 5, "rest_days_a": 4, "rest_days_b": 4,
                 "vrs_known": 1.0, "vrs_log_rank_a": 2.0, "vrs_log_rank_b": 2.0, "roster_changes_a": 0, "roster_changes_b": 0}.items():
        row[FEATURE_NAMES.index(n)] = v
    d = design(row, 0.0)
    assert all(abs(v) < 1e-12 for v in d.values())
    z = np.array([[d[k] for k in d]])
    assert predict_final(np.array([0.0]), z, np.ones(len(d)))[0] == 0.5


def test_the_correction_is_regularised_and_capped():
    rng = np.random.default_rng(3)
    n = 400
    base = rng.normal(scale=0.8, size=n)
    Z = rng.normal(size=(n, 4))
    y = (rng.random(n) < 1 / (1 + np.exp(-(base + 3 * Z[:, 0])))).astype(float)
    w_small = fit_correction(base, Z, y, lam=1e6)
    assert np.max(np.abs(w_small)) < 1e-2                     # a huge penalty keeps the base
    w = fit_correction(base, Z, y, lam=0.3)
    p = predict_final(base, Z * 50, w)                          # an extreme context
    corr = np.log(p / (1 - p)) - base
    assert np.max(np.abs(corr)) <= CAP + 1e-9                   # never more than CAP logits off the base


def test_no_fact_inside_the_embargo_reaches_the_design():
    ms = hist()
    target = ms[200]
    late = {m.id for m in ms if target.at - EMBARGO < m.at < target.at}
    assert late
    flipped = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa, m.key_a, m.key_b) if m.id in late else m for m in ms]
    row = lambda h: build(h)[0][[m.id for m in sorted(h, key=lambda m: (m.at, m.id))].index(target.id)]
    assert design(row(ms), 0.2) == design(row(flipped), 0.2)


def payload(ms):
    iso = lambda t: dt.datetime.fromtimestamp(t, dt.timezone.utc).isoformat()
    return {"finished": [{"id": m.id, "scheduled_at": iso(m.at), "team1_id": m.a, "team2_id": m.b, "format": m.fmt,
                          "team1_score": m.sa, "team2_score": m.sb} for m in ms]}


def test_the_study_is_deterministic_and_reports_every_variant_against_the_base():
    p = payload(hist(500, seed=9))
    a, b = study(p, B=500), study(p, B=500)
    assert a == b
    assert set(a["variants"]) == {k for k, v in VARIANTS.items() if v}
    for v in a["variants"].values():
        assert v["vsBase"]["n"] == a["test"] and "hiAdj" in v["vsBase"]
        assert isinstance(v["passesPreregistered"], bool)
    assert a["decision"].startswith(("gravar em sombra", "resultado negativo"))


def live_payload(ms, now, ups):
    iso = lambda t: dt.datetime.fromtimestamp(t, dt.timezone.utc).isoformat()
    p = payload([m for m in ms if m.at < now])
    p["upcoming"] = [{"id": i, "scheduled_at": iso(at), "team1_id": a, "team2_id": b, "format": "BO3"} for i, at, a, b in ups]
    return p


def test_the_recorded_shadow_uses_fixed_names_the_24h_cut_and_the_fixture_identity():
    from cs2ml.contextual import LIVE, live_version, prospective
    ms = hist(400, seed=5)
    now = ms[-1].at + 0.5 * DAY
    p = live_payload(ms, now, [("up1", now + 3 * 3600, "t1", "t6"), ("far", now + 40 * 3600, "t2", "t5")])
    rows = prospective(p, now=now)
    assert {r["model_version"] for r in rows} == {live_version(n, lam) for n, lam in LIVE.items()}
    assert {r["match_id"] for r in rows} == {"up1"}             # beyond the 26 h horizon: nothing
    cut = dt.datetime.fromisoformat(rows[0]["data_cutoff_at"].replace("Z", "+00:00")).timestamp()
    assert abs(cut - (now - EMBARGO)) < 1
    for r in rows:
        assert 0 < r["team1_prob"] < 1 and r["snapshot"]["team1_id"] == "t1" and r["snapshot"]["team2_id"] == "t6"
        assert r["features"]["lambda"] in LIVE.values() and r["features"]["n_fit"] >= 100
    # already recorded pairs are not sent again
    p["recorded"] = [{"match_id": "up1", "model_version": live_version("context", LIVE["context"])}]
    assert {r["model_version"] for r in prospective(p, now=now)} == {live_version("both", LIVE["both"])}


def test_the_recorded_shadow_ignores_results_inside_the_embargo_and_is_complementary():
    from cs2ml.contextual import prospective
    ms = hist(400, seed=6)
    now = ms[-1].at + 0.5 * DAY
    ups = [("ab", now + 2 * 3600, "t2", "t7"), ("ba", now + 2 * 3600, "t7", "t2")]
    rows = prospective(live_payload(ms, now, ups), now=now)
    late = {m.id for m in ms if m.at > now - EMBARGO}
    assert late
    flipped = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa, m.key_a, m.key_b) if m.id in late else m for m in ms]
    assert prospective(live_payload(flipped, now, ups), now=now) == rows
    by = {(r["match_id"], r["model_version"]): r["team1_prob"] for r in rows}
    for (mid, v), q in by.items():
        if mid == "ab":
            assert abs(q + by[("ba", v)] - 1) < 2e-6
