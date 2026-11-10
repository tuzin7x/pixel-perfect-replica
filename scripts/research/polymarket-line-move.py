#!/usr/bin/env python3
"""Does the pre-game price move continue into the close? (pre-registered 2026-11-10, diário)

Input: CSV of scripts/research/polymarket-close-history.py with the early/mid/late buckets.
usage: python3 -I scripts/research/polymarket-line-move.py <moves.csv>
"""
import csv, math, random, sys
from collections import defaultdict

MIN_N, FEE_MAX, SEED, B = 3, 0.0125, 20261110, 20000


def logit(p):
    p = min(0.999, max(0.001, p))
    return math.log(p / (1 - p))


def load(path):
    rows = []
    for r in csv.DictReader(open(path)):
        if any(not r[f"{b}_p"] or int(r[f"{b}_n"]) < MIN_N for b in ("early", "mid", "late")):
            continue
        e, m, l = float(r["early_p"]), float(r["mid_p"]), float(r["late_p"])
        rows.append({"t": int(r["start"]), "day": int(r["start"]) // 86400, "e": e, "m": m, "l": l,
                     "d1": logit(m) - logit(e), "d2": logit(l) - logit(m), "y": int(r["win1"])})
    rows.sort(key=lambda r: r["t"])
    return rows


def slope(rows):
    sxx = sum(r["d1"] ** 2 for r in rows)
    return sum(r["d1"] * r["d2"] for r in rows) / sxx if sxx > 0 else 0.0


def boot(rows, vals):
    by_day = defaultdict(list)
    for r, v in zip(rows, vals):
        by_day[r["day"]].append(v)
    days = list(by_day.values())
    rng = random.Random(SEED)
    means = []
    for _ in range(B):
        s = c = 0.0
        for _ in days:
            d = days[rng.randrange(len(days))]
            s += sum(d); c += len(d)
        means.append(s / c)
    means.sort()
    return means[int(0.025 * B)], means[int(0.975 * B) - 1], len(days)


def follow(rows, thr):
    """Buy at the mid price the side the price moved towards; gain = late - mid of that side."""
    picked = [r for r in rows if abs(r["d1"]) >= thr]
    gains = [(r["l"] - r["m"]) if r["d1"] > 0 else (r["m"] - r["l"]) for r in picked]
    return picked, gains


def main():
    rows = load(sys.argv[1])
    cut = int(len(rows) * 0.7)
    train, test = rows[:cut], rows[cut:]
    b = slope(train)
    print(f"n={len(rows)} treino={len(train)} teste={len(test)} | inclinacao d2~d1 no treino = {b:+.3f}")
    if len(test) < 100:
        print("amostra de teste insuficiente (< 100)"); return
    picked, gains = follow(test, 0.10)
    if len(picked) < 50:
        print(f"PRIMARIO: so {len(picked)} mercados com |d1| >= 0,10 no teste: inconclusivo"); return
    lo, hi, days = boot(picked, gains)
    mean = sum(gains) / len(gains)
    print(f"PRIMARIO (|d1| >= 0,10, seguir o movimento): n={len(picked)} ({days} dias) ganho medio = {mean:+.4f} IC95 [{lo:+.4f}, {hi:+.4f}] | exigido: limite inferior > {FEE_MAX}")
    print("RESULTADO:", "PASSA" if (b > 0 and lo > FEE_MAX) else "nao passa" + (" (inclinacao negativa: reversao nao conta, regra anti-artefato)" if b <= 0 else ""))
    print("\nSECUNDARIOS (so relatados)")
    print(f"inclinacao no teste = {slope(test):+.3f}")
    for thr in (0.05, 0.20):
        p, g = follow(test, thr)
        if len(p) >= 30:
            lo, hi, _ = boot(p, g)
            print(f"|d1| >= {thr}: n={len(p)} ganho medio = {sum(g) / len(g):+.4f} IC95 [{lo:+.4f}, {hi:+.4f}]")
    # outcome check: did following the move also win more than the mid price implied?
    p, _ = follow(test, 0.10)
    edge = [((r["y"] if r["d1"] > 0 else 1 - r["y"]) - (r["m"] if r["d1"] > 0 else 1 - r["m"])) for r in p]
    lo, hi, _ = boot(p, edge)
    print(f"resultado do jogo menos preco do meio (lado seguido): {sum(edge) / len(edge):+.4f} IC95 [{lo:+.4f}, {hi:+.4f}]")


if __name__ == "__main__":
    main()
