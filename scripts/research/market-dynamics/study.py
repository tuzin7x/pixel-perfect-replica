# market-dynamics-v1: pre-registro em PREREG.txt (sha256 cda598a2...). Dados: rows.txt (md5 ea7a75ec...).
import sys, math, json
import numpy as np
D = sys.argv[1]
SEED, B = 20261109, 10000
KTESTS = 13
ALPHA_B = 0.05 / KTESTS
rows = []
for line in open(f"{D}/rows.txt"):
    f = line.strip()[1:-1].split(",")
    def num(i):
        return float(f[i]) if f[i] != "" else None
    def bo(i):
        return None if f[i] == "" else f[i] == "t"
    def book(i):
        v = [num(i + j) for j in range(4)]
        return None if v[0] is None else v  # a1,b1,a2,b2
    rows.append(dict(id=f[0], k=int(f[1]), fmt=f[2],
        c60y=bo(3), c60o=num(4), c60=book(5), c6y=bo(9), c6o=num(10), c6=book(11),
        sny=bo(15), sno=num(16), sn=book(17),
        a24s=bo(21), a24o=num(22), a24=book(23), a12s=bo(27), a12o=num(28), a12=book(29),
        a6s=bo(33), a6o=num(34), a6=book(35), a24y=bo(39), mk1=num(40), mk2=num(41), nontr=num(42), n24=num(43)))
rows.sort(key=lambda r: r["k"])
N = len(rows); ndev = round(0.8 * N)
for i, r in enumerate(rows):
    r["split"] = "dev" if i < ndev else "test"
cut = rows[ndev]["k"]

def fair1(bk):
    a1, b1, a2, b2 = bk; m1, m2 = (a1 + b1) / 2, (a2 + b2) / 2
    return m1 / (m1 + m2)
def orient(bk, same):
    return bk if same else [bk[2], bk[3], bk[0], bk[1]]
rng = np.random.default_rng(SEED)
def boot_mean(x):
    x = np.asarray(x, float); n = len(x)
    if n < 2: return (float("nan"),) * 4
    idx = rng.integers(0, n, (B, n)); bm = x[idx].mean(1)
    lo95, hi95 = np.percentile(bm, [2.5, 97.5]); loD, hiD = np.percentile(bm, [100 * ALPHA_B / 2, 100 - 100 * ALPHA_B / 2])
    return lo95, hi95, loD, hiD
def summ(x):
    x = list(x); n = len(x)
    if n == 0: return dict(n=0)
    lo, hi, loD, hiD = boot_mean(x)
    return dict(n=n, mean=float(np.mean(x)), sd=float(np.std(x, ddof=1)) if n > 1 else None, ci95=[lo, hi], ciD=[loD, hiD])
def verdict(dev, test, direction):
    # direction: +1 (expects >0), 0 two-sided
    if dev.get("n", 0) < 30 or test.get("n", 0) < 15: return "inconclusivo (n)"
    loD, hiD = dev["ciD"]
    sig = (loD > 0) if direction > 0 else (loD > 0 or hiD < 0)
    if not sig: return "nao passou"
    same = np.sign(test["mean"]) == np.sign(dev["mean"])
    return "PASSOU" if same else "nao passou (teste com sinal oposto)"
out = {"N": N, "ndev": ndev, "ntest": N - ndev, "test_from_epoch": cut}

# ---------- H1 ----------
def h1_obs(r, anc):
    bk, o, same = r[anc], r[anc + "o"], r[anc + "s"]
    if bk is None or r["c60"] is None or same is None or not (o < r["c60o"]): return None
    e = orient(bk, same); p1 = fair1(e)
    if p1 == 0.5: return None
    c1 = fair1(r["c60"]); y1 = 1 if r["c60y"] else 0
    res = {}
    for side in ("fav", "dog"):
        s1 = (p1 > 0.5) == (side == "fav")
        ask = e[0] if s1 else e[2]; bid = e[1] if s1 else e[3]
        cf = c1 if s1 else 1 - c1; y = y1 if s1 else 1 - y1
        res[side] = dict(clv=cf / ask - 1, roi=y / ask - 1, clv_bid=cf / bid - 1, ask=ask)
    return res
out["H1"] = {}
for anc in ("a24", "a12", "a6"):
    for side in ("fav", "dog"):
        d = {sp: [h1_obs(r, anc) for r in rows if r["split"] == sp] for sp in ("dev", "test")}
        d = {sp: [o[side] for o in v if o] for sp, v in d.items()}
        dev, test = summ([o["clv"] for o in d["dev"]]), summ([o["clv"] for o in d["test"]])
        allv = d["dev"] + d["test"]
        out["H1"][f"{anc}-{side}"] = dict(dev=dev, test=test, verdict=verdict(dev, test, +1),
            all_clv=summ([o["clv"] for o in allv]), all_roi=summ([o["roi"] for o in allv]),
            all_clv_at_bid_secondary=summ([o["clv_bid"] for o in allv]))

# ---------- H2 / H5 calibration close (tick c6 or snapshot sn, latest) ----------
def calib(r):
    c = []
    if r["c6"] is not None: c.append((r["c6o"], r["c6"], r["c6y"], "tick"))
    if r["sn"] is not None: c.append((r["sno"], r["sn"], r["sny"], "snap"))
    if not c: return None
    o, bk, y, src = max(c, key=lambda t: t[0])
    return dict(bk=bk, y1=1 if y else 0, p1=fair1(bk), src=src, spread=((bk[0] - bk[1]) + (bk[2] - bk[3])) / 2, lead_min=(r["k"] - o) / 60)
for r in rows: r["cal"] = calib(r)
def h2_obs(r):
    c = r["cal"]
    if c is None or c["p1"] == 0.5: return None
    s1 = c["p1"] > 0.5; bk = c["bk"]
    pf = c["p1"] if s1 else 1 - c["p1"]; yf = c["y1"] if s1 else 1 - c["y1"]
    af, ad = (bk[0], bk[2]) if s1 else (bk[2], bk[0])
    return dict(gap=yf - pf, roi_fav=yf / af - 1, roi_dog=(1 - yf) / ad - 1, pf=pf, yf=yf)
H2 = {sp: [o for o in (h2_obs(r) for r in rows if r["split"] == sp) if o] for sp in ("dev", "test")}
out["H2"] = {}
for key, dirn in (("gap", 0), ("roi_fav", +1), ("roi_dog", +1)):
    dev, test = summ([o[key] for o in H2["dev"]]), summ([o[key] for o in H2["test"]])
    out["H2"][key] = dict(dev=dev, test=test, verdict=verdict(dev, test, dirn), all=summ([o[key] for o in H2["dev"] + H2["test"]]))
allh2 = H2["dev"] + H2["test"]
bins = [(0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 1.01)]
out["H2"]["bins"] = [dict(bin=b, n=len(v), mean_p=float(np.mean([o["pf"] for o in v])) if v else None, hit=float(np.mean([o["yf"] for o in v])) if v else None)
                     for b in bins for v in [[o for o in allh2 if b[0] <= o["pf"] < b[1]]]]
ece = sum(x["n"] * abs(x["hit"] - x["mean_p"]) for x in out["H2"]["bins"] if x["n"]) / len(allh2)
out["H2"]["ece_all"] = ece
pf = np.array([o["pf"] for o in allh2]); yf = np.array([o["yf"] for o in allh2])
out["H2"]["logloss_close_all"] = float(-np.mean(yf * np.log(pf) + (1 - yf) * np.log(1 - pf)))
out["H2"]["brier_close_all"] = float(np.mean((yf - pf) ** 2))

# ---------- H3 ----------
lg = lambda p: math.log(p / (1 - p))
def h3_obs(r):
    if r["a24"] is None or r["a6"] is None or r["c60"] is None or r["a24s"] is None or r["a6s"] is None: return None
    if not (r["a24o"] < r["a6o"] < r["c60o"]): return None
    p24 = fair1(orient(r["a24"], r["a24s"])); p6 = fair1(orient(r["a6"], r["a6s"])); pc = fair1(r["c60"])
    return (lg(p6) - lg(p24), lg(pc) - lg(p6))
def slope_boot(pairs):
    x = np.array([p[0] for p in pairs]); y = np.array([p[1] for p in pairs]); n = len(x)
    if n < 3 or (x ** 2).sum() == 0: return dict(n=n)
    b = (x * y).sum() / (x * x).sum(); idx = rng.integers(0, n, (B, n))
    xs, ys = x[idx], y[idx]; den = (xs * xs).sum(1); ok = den > 0; bs = (xs * ys).sum(1)[ok] / den[ok]
    return dict(n=n, mean=float(b), ci95=list(np.percentile(bs, [2.5, 97.5])), ciD=list(np.percentile(bs, [100 * ALPHA_B / 2, 100 - 100 * ALPHA_B / 2])))
H3 = {sp: [o for o in (h3_obs(r) for r in rows if r["split"] == sp) if o] for sp in ("dev", "test")}
d3, t3 = slope_boot(H3["dev"]), slope_boot(H3["test"])
out["H3"] = dict(dev=d3, test=t3, verdict=verdict(d3, t3, 0))
# exploratory (post-hoc, no decision): T-12h -> T-6h vs T-6h -> close
def h3x(r):
    if r["a12"] is None or r["a6"] is None or r["c60"] is None or r["a12s"] is None or r["a6s"] is None: return None
    if not (r["a12o"] < r["a6o"] < r["c60o"]): return None
    p12 = fair1(orient(r["a12"], r["a12s"])); p6 = fair1(orient(r["a6"], r["a6s"])); pc = fair1(r["c60"])
    return (lg(p6) - lg(p12), lg(pc) - lg(p6))
px = [o for o in (h3x(r) for r in rows) if o]
out["H3_exploratory_12_6_close"] = slope_boot(px)
out["H3_exploratory_nonzero_moves"] = sum(1 for p in px if abs(p[0]) > 1e-9)

# ---------- H4 (T-24h maker) ----------
def h4_obs(r):
    if r["a24"] is None or r["c60"] is None or r["a24s"] is None or not (r["a24o"] < r["c60o"]): return None
    e = orient(r["a24"], r["a24s"]); p1 = fair1(e); c1 = fair1(r["c60"]); y1 = 1 if r["c60y"] else 0
    # mk1/mk2 are in a24 orientation; convert to c60 orientation
    m1, m2 = (r["mk1"], r["mk2"]) if r["a24s"] else (r["mk2"], r["mk1"])
    res = {}
    for side in ("fav", "dog"):
        s1 = (p1 > 0.5) == (side == "fav")
        q = round((e[0] if s1 else e[2]) - 0.01, 4); mn = m1 if s1 else m2
        filled = mn is not None and mn <= q + 1e-9
        cf = c1 if s1 else 1 - c1; y = y1 if s1 else 1 - y1
        res[side] = dict(filled=filled, clv=cf / q - 1 if filled else None, roi=y / q - 1 if filled else None)
    return res
out["H4"] = {}
for side in ("fav", "dog"):
    d = {sp: [o[side] for o in (h4_obs(r) for r in rows if r["split"] == sp) if o] for sp in ("dev", "test")}
    dev = summ([o["clv"] for o in d["dev"] if o["filled"]]); test = summ([o["clv"] for o in d["test"] if o["filled"]])
    out["H4"][side] = dict(posted=len(d["dev"]) + len(d["test"]), filled=sum(o["filled"] for o in d["dev"] + d["test"]), dev=dev, test=test, verdict=verdict(dev, test, +1))

# ---------- H5 ----------
cal = [(r, r["cal"]) for r in rows if r["cal"] is not None]
med = float(np.median([c["spread"] for _, c in cal])); out["H5_median_spread"] = med
def fit_logit(X, y, iters=50):
    w = np.zeros(X.shape[1])
    for _ in range(iters):
        p = 1 / (1 + np.exp(-X @ w)); g = X.T @ (y - p); H = (X * (p * (1 - p))[:, None]).T @ X + 1e-9 * np.eye(X.shape[1])
        w = w + np.linalg.solve(H, g)
    return w
def h5_fit(sub, key="spread", thr=None):
    L = np.array([lg(min(max(c["p1"], 0.01), 0.99)) for _, c in sub]); y = np.array([c["y1"] for _, c in sub], float)
    W = np.array([1.0 if (c["spread"] > thr if key == "spread" else (r["nontr"] or 0) > thr) else 0.0 for r, c in sub])
    X = np.column_stack([L, W * L]); n = len(y)
    if n < 10 or W.sum() < 3 or (1 - W).sum() < 3: return dict(n=n, nwide=int(W.sum()))
    w = fit_logit(X, y); cs = []
    for _ in range(B):
        i = rng.integers(0, n, n)
        if W[i].sum() < 2 or (1 - W[i]).sum() < 2: continue
        try: cs.append(fit_logit(X[i], y[i], 25)[1])
        except np.linalg.LinAlgError: pass
    cs = np.array(cs); cs = cs[np.isfinite(cs) & (np.abs(cs) < 50)]
    return dict(n=n, nwide=int(W.sum()), b=float(w[0]), mean=float(w[1]), ci95=list(np.percentile(cs, [2.5, 97.5])), ciD=list(np.percentile(cs, [100 * ALPHA_B / 2, 100 - 100 * ALPHA_B / 2])), nboot=len(cs))
d5 = h5_fit([x for x in cal if x[0]["split"] == "dev"], thr=med); t5 = h5_fit([x for x in cal if x[0]["split"] == "test"], thr=med)
out["H5"] = dict(dev=d5, test=t5, verdict=verdict(d5, t5, 0), all=h5_fit(cal, thr=med))
# secondary: log loss by group
for name, grp in (("narrow", [c for _, c in cal if c["spread"] <= med]), ("wide", [c for _, c in cal if c["spread"] > med])):
    p = np.array([c["p1"] for c in grp]); y = np.array([c["y1"] for c in grp])
    out[f"H5_ll_{name}"] = dict(n=len(grp), ll=float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))), brier=float(np.mean((y - p) ** 2)))
nt = [x for x in cal if x[0]["nontr"] is not None]
mnt = float(np.median([x[0]["nontr"] for x in nt])); out["H5_secondary_nontradeable"] = dict(median=mnt, fit=h5_fit(nt, key="nontr", thr=mnt))
out["src_counts"] = {s: sum(1 for _, c in cal if c["src"] == s) for s in ("tick", "snap")}
out["lead_min_median"] = float(np.median([c["lead_min"] for _, c in cal]))
print(json.dumps(out, indent=1, default=lambda o: float(o) if isinstance(o, (np.floating,)) else str(o)))
