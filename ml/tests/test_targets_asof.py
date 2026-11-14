"""Performance mission (2026-11-14): forecast targets read the walk's state AS OF their cutoff.

`build`/`champion_elo` used to walk the whole history before any target, so with an `as_of` earlier than
the last history series a target read later results. Production calls use as_of = now (after all history)
and were not affected; replays were."""
import numpy as np

from cs2ml.features import EMBARGO, Match, build, champion_elo

DAY = 86400.0
T0 = 1.79e9


def hist(n=240, seed=4):
    rng = np.random.default_rng(seed)
    teams = [f"t{i}" for i in range(6)]
    out = []
    for i in range(n):
        a, b = rng.choice(teams, 2, replace=False)
        win = rng.random() < 0.5 + 0.07 * (int(a[1:]) - int(b[1:]))
        out.append(Match(f"m{i}", T0 + i * DAY * 0.5, str(a), str(b), "BO3", int(rng.integers(0, 2)), 2 if win else 1, 1 if win else 2, str(a), str(b)))
    return out


def flip(ms, ids):
    return [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa, m.key_a, m.key_b) if m.id in ids else m for m in ms]


def test_results_after_the_cutoff_never_reach_a_target():
    ms = hist()
    as_of = ms[150].at + 0.25 * DAY                       # a replay in the middle of the history
    targets = [Match("up1", as_of + 3600, "t1", "t4", "BO3", 1, 0, 0, "t1", "t4"), Match("up2", as_of + 7200, "t0", "t5", "BO3", 0, 0, 0, "t0", "t5")]
    later = {m.id for m in ms if m.at + EMBARGO > as_of}   # every result not yet available at the cutoff
    a = build(ms, targets=targets, as_of=as_of)[4]
    b = build(flip(ms, later), targets=targets, as_of=as_of)[4]
    assert np.allclose(np.array(a), np.array(b))
    ea, eb = champion_elo(ms, targets=targets, as_of=as_of)[1], champion_elo(flip(ms, later), targets=targets, as_of=as_of)[1]
    assert ea == eb


def test_a_target_reads_exactly_the_history_before_its_cutoff():
    ms = hist()
    as_of = ms[150].at + 0.25 * DAY
    targets = [Match("up1", as_of + 3600, "t2", "t3", "BO3", 1, 0, 0, "t2", "t3")]
    before = [m for m in ms if m.at < as_of]
    assert np.allclose(np.array(build(ms, targets=targets, as_of=as_of)[4]), np.array(build(before, targets=targets, as_of=as_of)[4]))
    assert champion_elo(ms, targets=targets, as_of=as_of)[1] == champion_elo(before, targets=targets, as_of=as_of)[1]


def test_history_rows_are_unchanged_by_targets_and_production_reads_are_identical():
    ms = hist()
    X0, y0, ids0, t0, _, _ = build(ms)
    now = ms[-1].at + DAY
    targets = [Match("up", now + 3600, "t1", "t2", "BO3", 1, 0, 0, "t1", "t2"), Match("new", now + 7200, "zz", "t3", "BO3", 1, 0, 0, "zz", "t3")]
    X1, y1, ids1, t1, tX, tids = build(ms, targets=targets, as_of=now)
    assert np.allclose(np.array(X0), np.array(X1)) and y0 == y1 and ids0 == ids1
    assert tids == ["up", "new"] and len(tX) == 2
    # as_of after all history (production): a target reads the state after every available result
    mid = [Match("mid", ms[100].at + 1, "t1", "t2", "BO3", 1, 0, 0, "t1", "t2")]
    X2 = build(ms, targets=mid, as_of=ms[100].at + 1)[0]
    assert np.allclose(np.array(X0), np.array(X2))           # a target inside the history never changes history rows
