#!/usr/bin/env python3
"""Treino e inferencia Python/LightGBM do 7x Bot (pre_match, live, fix).

Uso:
  python3 scripts/sevenx_bot_train_lgbm.py --train    # treino diario + gate estatistico + salva .pkl (com backup .prev.pkl)
  python3 scripts/sevenx_bot_train_lgbm.py --predict  # gera probabilidades ao vivo/pre-jogo em native_7x.lgbm_predictions
"""
from __future__ import annotations

import json
import math
import os
import pickle
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

try:
    import numpy as np
    from sklearn.isotonic import IsotonicRegression
    import lightgbm as lgb
except ImportError as exc:
    print(json.dumps({"status": "skipped", "reason": f"dependencia ausente: {exc}"}))
    sys.exit(0)

MODEL_DIR = Path(os.environ.get("SEVENX_ML_DIR", "/var/lib/sevenx-ml"))
MODES = {
    "pre_match": ["prior", "recentForm", "mapForm", "rosterContinuity", "rank", "mapHistWrDiff", "mapHistPistolDiff"],
    "live": ["prior", "recentForm", "mapForm", "rosterContinuity", "rank", "mapHistWrDiff", "mapHistPistolDiff",
             "seriesScore", "roundScore", "playersAlive", "equipment", "advantageUpsets"],
    "fix": ["prior", "recentForm", "mapForm", "rosterContinuity", "rank", "mapHistWrDiff", "mapHistPistolDiff",
            "seriesScore", "roundScore", "playersAlive", "equipment", "advantageUpsets",
            "moneyShare", "eliteFlow", "similarFlow", "sideSwitches"],
}
MIN_TRAIN = 150
MIN_HOLDOUT = 150
HALF_LIFE_DAYS = 45.0
DAY_MS = 86_400_000.0


def psql_json(query: str):
    res = subprocess.run(
        ["docker", "exec", "-i", "7x-platform-db", "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
         "-U", "supabase_admin", "-d", "sevenx"],
        input=query, text=True, capture_output=True
    )
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip())
    out = res.stdout.strip()
    return json.loads(out) if out else []


def encode_row(features: dict, keys: list[str]) -> list[float]:
    vec = []
    for k in keys:
        v = features.get(k)
        if v is None or not isinstance(v, (int, float)) or not math.isfinite(v):
            vec.append(0.0)
        elif k == "prior":
            vec.append(max(-1.0, min(1.0, (float(v) - 0.5) * 2.0)))
        else:
            vec.append(max(-1.0, min(1.0, float(v))))
    return vec


def logloss_arr(p: np.ndarray, y: np.ndarray) -> np.ndarray:
    p = np.clip(p, 0.01, 0.99)
    return -(y * np.log(p) + (1.0 - y) * np.log(1.0 - p))


def train_mode(rows: list[dict], mode: str, now_ms: float) -> dict:
    keys = MODES[mode]
    eligible = [
        r for r in rows
        if r.get("mode") == mode
        and r.get("resultObservedAt", 0) <= now_ms - DAY_MS
        and r.get("features", {}).get("prior") not in (None, 0, 1)
    ]
    eligible.sort(key=lambda r: (r.get("capturedAt", 0), r.get("matchId", "")))
    seen, unique = set(), []
    for r in eligible:
        mid = r.get("matchId")
        if mid and mid not in seen:
            seen.add(mid)
            unique.append(r)

    if len(unique) < MIN_TRAIN + MIN_HOLDOUT:
        return {"status": "lgbm_coletando", "engine": "lightgbm-v1", "mode": mode, "samples": len(unique)}

    val = unique[-MIN_HOLDOUT:]
    cutoff = val[0]["capturedAt"] - DAY_MS
    trn = [r for r in unique[:-MIN_HOLDOUT] if r.get("resultObservedAt", 0) <= cutoff]
    if len(trn) < MIN_TRAIN:
        return {"status": "lgbm_coletando", "engine": "lightgbm-v1", "mode": mode, "samples": len(unique)}

    X_tr = np.array([encode_row(r["features"], keys) for r in trn], dtype=np.float32)
    y_tr = np.array([1.0 if r["winnerTeamId"] == r["team1Id"] else 0.0 for r in trn], dtype=np.float32)
    ages_days = np.maximum(0.0, (now_ms - np.array([r["capturedAt"] for r in trn], dtype=np.float64)) / DAY_MS)
    w_tr = np.power(0.5, ages_days / HALF_LIFE_DAYS)

    X_va = np.array([encode_row(r["features"], keys) for r in val], dtype=np.float32)
    y_va = np.array([1.0 if r["winnerTeamId"] == r["team1Id"] else 0.0 for r in val], dtype=np.float32)
    p_prior = np.array([float(r["features"]["prior"]) for r in val], dtype=np.float64)

    split = max(int(len(trn) * 0.8), 100)
    clf = lgb.LGBMClassifier(
        objective="binary", n_estimators=140, learning_rate=0.04,
        max_depth=3, num_leaves=7, min_child_samples=25,
        subsample=0.8, colsample_bytree=0.8, reg_lambda=5.0, random_state=42, verbose=-1
    )
    clf.fit(X_tr[:split], y_tr[:split], sample_weight=w_tr[:split])
    cal = None
    if len(trn) - split >= 30:
        cal = IsotonicRegression(y_min=0.03, y_max=0.97, out_of_bounds="clip")
        cal.fit(clf.predict_proba(X_tr[split:])[:, 1], y_tr[split:])
        p_va = cal.predict(clf.predict_proba(X_va)[:, 1])
    else:
        p_va = np.clip(clf.predict_proba(X_va)[:, 1], 0.03, 0.97)

    l_ch = logloss_arr(p_va, y_va)
    l_pr = logloss_arr(p_prior, y_va)
    deltas = l_ch - l_pr
    mean_delta = float(np.mean(deltas))
    se_delta = float(np.std(deltas, ddof=1) / math.sqrt(len(deltas)))
    ic95_upper = mean_delta + 1.96 * se_delta
    margin_passed = (mean_delta <= -0.005) and (ic95_upper < 0.0)

    mean_p = float(np.mean(p_va))
    std_p = float(np.std(p_va))
    extreme_rate = float(np.mean((p_va > 0.95) | (p_va < 0.05)))
    sanity_passed = (std_p >= 0.04) and (0.35 <= mean_p <= 0.65) and (extreme_rate <= 0.20)

    clvs = [float(r["clv"]) for r in val if r.get("clv") is not None]
    mean_clv = float(np.mean(clvs)) if clvs else None
    clv_passed = (mean_clv > 0.0) if len(clvs) >= 30 else True

    passed_all = margin_passed and sanity_passed and clv_passed
    version = f"lgbm-{mode}-{datetime.now(timezone.utc).strftime('%Y%m%d')}"
    if passed_all:
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        target = MODEL_DIR / f"lgbm_{mode}.pkl"
        if target.exists():
            shutil.copy2(target, MODEL_DIR / f"lgbm_{mode}.prev.pkl")
        with open(target, "wb") as fh:
            pickle.dump({"clf": clf, "cal": cal, "keys": keys, "version": version}, fh)

    return {
        "status": "lgbm_promovido" if passed_all else "lgbm_reprovado",
        "engine": "lightgbm-calibrated-v1",
        "version": version,
        "mode": mode,
        "trainingSize": len(trn),
        "validationSize": len(val),
        "challengerLogLoss": round(float(np.mean(l_ch)), 5),
        "priorLogLoss": round(float(np.mean(l_pr)), 5),
        "deltaLogLoss": round(mean_delta, 5),
        "ic95Upper": round(ic95_upper, 5),
        "meanClv": round(mean_clv, 5) if mean_clv is not None else None,
        "clvSamples": len(clvs),
        "marginPassed": margin_passed,
        "sanityPassed": sanity_passed,
        "clvPassed": clv_passed,
        "rolledBack": False,
    }


def fetch_all_training_rows() -> list[dict]:
    rows: list[dict] = []
    for fn in ("sevenx_bot_training_input", "sevenx_cito_training_input"):
        offset = 0
        while True:
            batch = psql_json(f"""
                select coalesce(jsonb_agg(row_data), '[]'::jsonb) from (
                  select jsonb_set(
                    o.row_data || jsonb_build_object('clv', bm.avg_clv),
                    '{{features}}',
                    coalesce(o.row_data->'features', '{{}}'::jsonb) || jsonb_build_object(
                      'mapHistWrDiff', coalesce(mh1.wr - mh2.wr, 0),
                      'mapHistPistolDiff', coalesce(mh1.pis - mh2.pis, 0)
                    )
                  ) as row_data
                  from public.{fn}({offset}) as o(row_data)
                  left join lateral (
                    select avg(b.clv) as avg_clv from native_7x.bot_memory b
                    where b.match_id = (o.row_data->>'matchId')::uuid and b.clv is not null
                  ) bm on true
                  left join lateral (
                    select avg(case when h.won_map then 1.0 else 0.0 end) as wr, avg(h.pistol_won / 2.0) as pis
                    from native_7x.team_map_history h
                    where h.team_id = (o.row_data->>'team1Id')::uuid
                      and h.played_at < to_timestamp(((o.row_data->>'kickoffAt')::numeric / 1000.0) - 86400)
                      and h.played_at >= to_timestamp(((o.row_data->>'kickoffAt')::numeric / 1000.0) - 90 * 86400)
                  ) mh1 on true
                  left join lateral (
                    select avg(case when h.won_map then 1.0 else 0.0 end) as wr, avg(h.pistol_won / 2.0) as pis
                    from native_7x.team_map_history h
                    where h.team_id = (o.row_data->>'team2Id')::uuid
                      and h.played_at < to_timestamp(((o.row_data->>'kickoffAt')::numeric / 1000.0) - 86400)
                      and h.played_at >= to_timestamp(((o.row_data->>'kickoffAt')::numeric / 1000.0) - 90 * 86400)
                  ) mh2 on true
                ) t;
            """)
            rows.extend(batch)
            if len(batch) < 500:
                break
            offset += 500
    return rows


def run_train():
    now_ms = datetime.now(timezone.utc).timestamp() * 1000.0
    rows = fetch_all_training_rows()
    out = []
    for mode in ("pre_match", "live", "fix"):
        res = train_mode(rows, mode, now_ms)
        out.append(res)
        payload = json.dumps(res).replace("'", "''")
        psql_json(f"insert into public.sevenx_bot_training_runs (mode, result) values ('{mode}', '{payload}'::jsonb) returning '[]'::jsonb;")
    print(json.dumps({"action": "train", "results": out}))


def run_predict():
    loaded = {}
    for mode in MODES:
        path = MODEL_DIR / f"lgbm_{mode}.pkl"
        if path.exists():
            with open(path, "rb") as fh:
                loaded[mode] = pickle.load(fh)
    if not loaded:
        print(json.dumps({"action": "predict", "predictions": 0, "reason": "nenhum modelo aprovado ainda"}))
        return

    latest_obs = psql_json("""
        select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) from (
          select distinct on (o.match_id, o.mode) o.match_id, o.mode,
            o.features || jsonb_build_object(
              'mapHistWrDiff', coalesce(mh1.wr - mh2.wr, 0),
              'mapHistPistolDiff', coalesce(mh1.pis - mh2.pis, 0)
            ) as features
          from public.sevenx_bot_observations o
          join public.matches m on m.id = o.match_id
          left join lateral (
            select avg(case when h.won_map then 1.0 else 0.0 end) as wr, avg(h.pistol_won / 2.0) as pis
            from native_7x.team_map_history h
            where h.team_id = o.team1_id and h.played_at < now() - interval '24 hours' and h.played_at >= now() - interval '90 days'
          ) mh1 on true
          left join lateral (
            select avg(case when h.won_map then 1.0 else 0.0 end) as wr, avg(h.pistol_won / 2.0) as pis
            from native_7x.team_map_history h
            where h.team_id = o.team2_id and h.played_at < now() - interval '24 hours' and h.played_at >= now() - interval '90 days'
          ) mh2 on true
          where m.status in ('upcoming', 'live') and o.observed_at >= now() - interval '30 minutes'
          order by o.match_id, o.mode, o.observed_at desc
        ) q;
    """)
    written = 0
    for row in latest_obs:
        mode = row.get("mode")
        bundle = loaded.get(mode)
        if not bundle:
            continue
        X = np.array([encode_row(row.get("features") or {}, bundle["keys"])], dtype=np.float32)
        raw_p = float(bundle["clf"].predict_proba(X)[0, 1])
        p = float(bundle["cal"].predict([raw_p])[0]) if bundle.get("cal") is not None else raw_p
        p = max(0.03, min(0.97, p))
        ver = str(bundle["version"]).replace("'", "''")
        mid = str(row["match_id"]).replace("'", "''")
        psql_json(f"""
            insert into native_7x.lgbm_predictions (match_id, mode, team1_prob, model_version, predicted_at)
            values ('{mid}'::uuid, '{mode}', {p:.6f}, '{ver}', now())
            on conflict (match_id, mode) do update
              set team1_prob = excluded.team1_prob,
                  model_version = excluded.model_version,
                  predicted_at = now()
            returning '[]'::jsonb;
        """)
        written += 1
    print(json.dumps({"action": "predict", "predictions": written, "modes": list(loaded.keys())}))


if __name__ == "__main__":
    if "--predict" in sys.argv:
        run_predict()
    else:
        run_train()
