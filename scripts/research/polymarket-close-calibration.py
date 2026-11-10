#!/usr/bin/env python3
"""Favourite-longshot test on Polymarket CS2 closes (pre-registered 2026-11-10, diário).

Input: CSV of scripts/research/polymarket-close-history.py. Stdlib only, fixed seed.
Primary: window 60 min, >= 3 trades; b fitted on the first 70 % (by kickoff), tested once on
the last 30 %: delta log loss (recalibrated - market), day-cluster bootstrap, 20 000 resamples.

usage: python3 -I scripts/research/polymarket-close-calibration.py <closes.csv>
"""
import csv, math, random, sys
from collections import defaultdict

EPS = 1e-4


def clip(p):
    return min(1 - EPS, max(EPS, p))


def logit(p):
    p = clip(p)
    return math.log(p / (1 - p))


def sig(x):
    return 1 / (1 + math.exp(-x))


def ll(p, y):
    p = clip(p)
    return -(math.log(p) if y else math.log(1 - p))


def load(path, window, min_n):
    rows = []
    for r in csv.DictReader(open(path)):
        if not r[f"p{window}"] or int(r[f"n{window}"]) < min_n:
            continue
        rows.append({"t": int(r["start"]), "m": float(r[f"p{window}"]), "y": int(r["win1"]), "bo": r["bo"], "day": int(r["start"]) // 86400})
    rows.sort(key=lambda r: r["t"])
    return rows


def fit(rows, intercept=False):
    """Logistic regression of y on logit(m): Newton steps, slope b and optional intercept a."""
    a, b = 0.0, 1.0
    for _ in range(60):
        ga = gb = haa = hab = hbb = 0.0
        for r in rows:
            x = logit(r["m"]); p = sig(a + b * x); w = p * (1 - p)
            ga += p - r["y"]; gb += (p - r["y"]) * x
            haa += w; hab += w * x; hbb += w * x * x
        if intercept:
            det = haa * hbb - hab * hab
            if abs(det) < 1e-12: break
            da = (hbb * ga - hab * gb) / det; db = (haa * gb - hab * ga) / det
        else:
            da, db = 0.0, gb / hbb if hbb > 0 else 0.0
        a -= da; b -= db
        if abs(da) + abs(db) < 1e-9: break
    return a, b


def boot(rows, deltas, n=20000, seed=20261110):
    by_day = defaultdict(list)
    for r, d in zip(rows, deltas):
        by_day[r["day"]].append(d)
    days = list(by_day.values())
    rng = random.Random(seed)
    means = []
    for _ in range(n):
        s = c = 0.0
        for _ in days:
            d = days[rng.randrange(len(days))]
            s += sum(d); c += len(d)
        means.append(s / c)
    means.sort()
    return means[int(0.025 * n)], means[int(0.975 * n) - 1], len(days)


def evaluate(path, window, min_n, label, intercept=False, bo=None):
    rows = [r for r in load(path, window, min_n) if bo is None or r["bo"] == bo]
    if len(rows) < 200:
        print(f"{label}: n={len(rows)} (insuficiente)"); return None
    cut = int(len(rows) * 0.7)
    train, test = rows[:cut], rows[cut:]
    a, b = fit(train, intercept)
    d = [ll(sig(a + b * logit(r["m"])), r["y"]) - ll(r["m"], r["y"]) for r in test]
    lo, hi, days = boot(test, d)
    mkt = sum(ll(r["m"], r["y"]) for r in test) / len(test)
    print(f"{label}: n={len(rows)} treino={len(train)} teste={len(test)} ({days} dias) | b={b:.3f}" + (f" a={a:+.3f}" if intercept else "") +
          f" | log loss mercado={mkt:.4f} | delta={sum(d) / len(d):+.5f} IC95 [{lo:+.5f}, {hi:+.5f}]" + ("  PASSA" if hi < 0 else "  nao passa"))
    return rows


def bins(rows):
    print("\nCalibracao do fechamento (lado do resultado 1 e do resultado 2 juntos, por preco do lado):")
    print("faixa        n     preco   acerto   dif     taxa   dif-taxa")
    sides = [(r["m"], r["y"]) for r in rows] + [(1 - r["m"], 1 - r["y"]) for r in rows]
    for i in range(10):
        lo, hi = i / 10, (i + 1) / 10
        g = [(m, y) for m, y in sides if lo <= m < hi or (i == 9 and m == 1)]
        if not g: continue
        pm = sum(m for m, _ in g) / len(g); wr = sum(y for _, y in g) / len(g)
        fee = 0.05 * pm * (1 - pm)
        print(f"{lo:.1f}-{hi:.1f}  {len(g):5d}   {pm:.3f}   {wr:.3f}   {wr - pm:+.3f}   {fee:.4f}  {wr - pm - fee:+.3f}")


def main():
    path = sys.argv[1]
    print("PRIMARIO (pre-registrado): janela 60 min, >= 3 negocios, sem intercepto")
    rows = evaluate(path, 60, 3, "primario")
    print("\nSECUNDARIOS (so relatados)")
    evaluate(path, 60, 3, "com intercepto", intercept=True)
    evaluate(path, 30, 3, "janela 30 min")
    evaluate(path, 180, 3, "janela 180 min")
    evaluate(path, 60, 1, ">= 1 negocio")
    evaluate(path, 60, 5, ">= 5 negocios")
    evaluate(path, 60, 3, "so BO1", bo="BO1")
    evaluate(path, 60, 3, "so BO3", bo="BO3")
    if rows:
        bins(rows)


if __name__ == "__main__":
    main()
