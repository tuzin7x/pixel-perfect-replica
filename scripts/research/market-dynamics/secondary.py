# Secundarios/exploratorios (pos-hoc, SEM poder de decisao). Mesmos dados.
import sys, math, json, runpy
import numpy as np
D = sys.argv[1]
sys.argv = ["study.py", D]
import io, contextlib
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    g = runpy.run_path(f"{D}/study.py")
rows, fair1, orient, summ, lg, fit_logit, rng = g["rows"], g["fair1"], g["orient"], g["summ"], g["lg"], g["fit_logit"], g["rng"]
mk = {}
for it in open(f"{D}/mk_explore.txt").read().strip().split(";"):
    i, h, a, b = it.split(","); mk[(i, int(h))] = (float(a), float(b))
res = {}
# 1) H1 decomposicao: deriva mid->mid e custo de meio spread (a6, a12)
for anc, h in (("a12", 12), ("a6", 6)):
    for side in ("fav", "dog"):
        drift, cost, mclv, mroi, fills, posted = [], [], [], [], 0, 0
        for r in rows:
            bk, o, s = r[anc], r[anc + "o"], r[anc + "s"]
            if bk is None or r["c60"] is None or s is None or not (o < r["c60o"]): continue
            e = orient(bk, s); p1 = fair1(e)
            if p1 == 0.5: continue
            s1 = (p1 > 0.5) == (side == "fav"); c1 = fair1(r["c60"]); cf = c1 if s1 else 1 - c1
            ef = p1 if s1 else 1 - p1; ask = e[0] if s1 else e[2]; y = (1 if r["c60y"] else 0); y = y if s1 else 1 - y
            drift.append(cf / ef - 1); cost.append(ef / ask - 1)
            # maker exploratorio
            m = mk.get((r["id"], h)); posted += 1
            if m:
                m1, m2 = m if s else (m[1], m[0]); mn = m1 if s1 else m2; q = round(ask - 0.01, 4)
                if mn <= q + 1e-9:
                    fills += 1; mclv.append(cf / q - 1); mroi.append(y / q - 1)
        res[f"{anc}-{side}"] = dict(drift_mid=summ(drift), cost_halfspread=summ(cost), maker_posted=posted, maker_filled=fills, maker_clv=summ(mclv), maker_roi=summ(mroi))
# 2) Calibracao: inclinacao y1 ~ b*logit(p1) (equivale a mscale de fatigue-market): dev e teste
cal = [(r, r["cal"]) for r in rows if r["cal"] is not None]
def slope(sub):
    L = np.array([lg(min(max(c["p1"], 0.01), 0.99)) for _, c in sub])[:, None]; y = np.array([c["y1"] for _, c in sub], float)
    b = fit_logit(L, y)[0]; bs = []
    for _ in range(10000):
        i = rng.integers(0, len(y), len(y)); bs.append(fit_logit(L[i], y[i], 25)[0])
    bs = np.array(bs); bs = bs[np.isfinite(bs) & (np.abs(bs) < 50)]
    return dict(n=len(y), b=float(b), ci95=list(np.percentile(bs, [2.5, 97.5])))
dev = [x for x in cal if x[0]["split"] == "dev"]; test = [x for x in cal if x[0]["split"] == "test"]
res["slope_dev"] = slope(dev); res["slope_test"] = slope(test)
# aplica b do dev ao teste: delta log loss (pareado)
bdev = res["slope_dev"]["b"]
d = []
for _, c in test:
    p = c["p1"]; q = 1 / (1 + math.exp(-bdev * lg(min(max(p, 0.01), 0.99)))); y = c["y1"]
    d.append(-(y * math.log(q) + (1 - y) * math.log(1 - q)) + (y * math.log(p) + (1 - y) * math.log(1 - p)))
res["slope_dev_applied_test_dLL"] = summ(d)
# 3) bins favorito por split
for nm, sub in (("dev", dev), ("test", test)):
    out = []
    for lo, hi in ((0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 1.01)):
        v = [c for _, c in sub if lo <= max(c["p1"], 1 - c["p1"]) < hi]
        hit = [((c["y1"] if c["p1"] > 0.5 else 1 - c["y1"])) for c in v]
        out.append(dict(bin=[lo, hi], n=len(v), p=float(np.mean([max(c["p1"], 1 - c["p1"]) for c in v])) if v else None, hit=float(np.mean(hit)) if v else None))
    res[f"bins_{nm}"] = out
# 4) formato
res["fmt"] = {f: sum(1 for r, _ in cal if r["fmt"] == f) for f in ("BO1", "BO3", "BO5")}
print(json.dumps(res, indent=1, default=float))
