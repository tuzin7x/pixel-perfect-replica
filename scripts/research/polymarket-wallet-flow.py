#!/usr/bin/env python3
"""Does following skilled Polymarket wallets beat the close? (pre-registered 2026-11-10, diário)

Inputs: closes CSV (polymarket-close-history.py) and its pre-game trades CSV (third argument).
usage: python3 -I scripts/research/polymarket-wallet-flow.py <closes.csv> <pregame-trades.csv>
"""
import csv, math, random, sys
from collections import defaultdict

MIN_MARKETS, T_MIN, FEE_MAX, SEED, B = 15, 2.0, 0.0125, 20261110, 20000


def main():
    closes_path, trades_path = sys.argv[1], sys.argv[2]
    mk = {}
    for r in csv.DictReader(open(closes_path)):
        mk[r["condition_id"]] = {"t": int(r["start"]), "y": int(r["win1"]), "p60": float(r["p60"]) if r["p60"] and int(r["n60"]) >= 3 else None}
    order = sorted(mk, key=lambda c: mk[c]["t"])
    cut = int(len(order) * 0.7)
    train, test = set(order[:cut]), set(order[cut:])

    # per wallet, per train market: stake and profit
    w_market = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0]))
    test_trades = defaultdict(list)
    n = 0
    for r in csv.DictReader(open(trades_path)):
        c = r["condition_id"]
        if c not in mk or not r["wallet"]:
            continue
        q, s = float(r["price"]), float(r["size"])
        toward1 = (r["outcome_index"] == "0") == (r["side"].upper() == "BUY")   # buys outcome 1 or sells outcome 2
        p_side = q if r["side"].upper() == "BUY" else 1 - q                     # price paid for the side taken
        y_side = mk[c]["y"] if toward1 else 1 - mk[c]["y"]
        stake = p_side * s
        n += 1
        if c in train:
            a = w_market[r["wallet"]][c]
            a[0] += stake; a[1] += s * (y_side - p_side)
        else:
            test_trades[c].append((int(r["age_s"]), r["wallet"], stake if toward1 else -stake))

    skilled = set()
    for w, ms in w_market.items():
        if len(ms) < MIN_MARKETS:
            continue
        profits = [v[1] for v in ms.values()]
        stake = sum(v[0] for v in ms.values())
        mean = sum(profits) / len(profits)
        var = sum((x - mean) ** 2 for x in profits) / (len(profits) - 1)
        t = mean / math.sqrt(var / len(profits)) if var > 0 else 0.0
        if stake > 0 and sum(profits) > 0 and t >= T_MIN:
            skilled.add(w)
    eligible = sum(1 for ms in w_market.values() if len(ms) >= MIN_MARKETS)
    print(f"negocios pre-jogo: {n} | carteiras no treino: {len(w_market)} | com >= {MIN_MARKETS} mercados: {eligible} | habilidosas: {len(skilled)}")

    def evaluate(label, wallets, threshold):
        rows = []
        for c in test:
            p = mk[c]["p60"]
            if p is None:
                continue
            flow = sum(x for age, w, x in test_trades.get(c, []) if age > 3600 and (wallets is None or w in wallets))
            if abs(flow) < threshold:
                continue
            side1 = flow > 0
            rows.append((mk[c]["t"] // 86400, (mk[c]["y"] if side1 else 1 - mk[c]["y"]) - (p if side1 else 1 - p)))
        if len(rows) < 30:
            print(f"{label}: n={len(rows)} (insuficiente)"); return None
        by_day = defaultdict(list)
        for d, g in rows:
            by_day[d].append(g)
        days = list(by_day.values())
        rng = random.Random(SEED)
        means = []
        for _ in range(B):
            s = k = 0.0
            for _ in days:
                d = days[rng.randrange(len(days))]
                s += sum(d); k += len(d)
            means.append(s / k)
        means.sort()
        lo, hi = means[int(0.025 * B)], means[int(0.975 * B) - 1]
        mean = sum(g for _, g in rows) / len(rows)
        print(f"{label}: n={len(rows)} ({len(days)} dias) ganho medio = {mean:+.4f} IC95 [{lo:+.4f}, {hi:+.4f}]")
        return lo

    lo = evaluate("PRIMARIO (habilidosas, |F| >= US$ 50)", skilled, 50)
    print("RESULTADO:", "PASSA" if (lo is not None and lo > FEE_MAX) else "nao passa", f"(exigido: limite inferior > {FEE_MAX})")
    print("\nSECUNDARIOS (so relatados)")
    evaluate("habilidosas, |F| >= US$ 20", skilled, 20)
    evaluate("habilidosas, |F| >= US$ 200", skilled, 200)
    evaluate("controle: todas as carteiras, |F| >= US$ 50", None, 50)
    evaluate("controle: todas as carteiras, |F| >= US$ 500", None, 500)


if __name__ == "__main__":
    main()
