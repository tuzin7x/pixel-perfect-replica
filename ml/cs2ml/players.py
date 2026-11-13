"""Player statistics of ESEA Advanced / ESL Challenger League matches (research; pre-registered
2026-11-11 in the diário). Two parts, both on the owner's self-hosted runner:

1. `collect`: reads the ESEA organizer on the official FACEIT Data API THROUGH the app
   (`/api/cron/ml`, action `faceit`: the key never leaves the server), in resumable blocks:
   championships of seasons >= 49 named Advanced / ECL / Challenger, their finished matches and
   the per-map statistics of every player. One request a second; state on the runner's disk.
2. `analyze`: links those matches to our fixtures (same two teams, start within 24 h), builds
   AS-OF player form (only maps that ended more than 24 h before the fixture) and asks one
   question: does player form add information to our forecast? logit(p) = a * logit(base) +
   sum b_k * feature_k, no intercept, antisymmetric features; first 70% choose the
   regularisation, last 30% are LOCKED and read once.

A report only: nothing is registered, promoted or shown, and nothing here reaches a pick."""
from __future__ import annotations

import json
import math
import os
import re
import time
import unicodedata
import urllib.error
import urllib.request
from collections import defaultdict

import numpy as np
from sklearn.linear_model import LogisticRegression

from .features import EMBARGO
from .models import EPS, metrics, paired_bootstrap
from .pipeline import _iso, _ll, snapshot

PLAYERS_ID = "faceit-players-v1"
ORGANIZER = "08b06cfc-74d0-454b-9a51-feda4b6b18da"
SEASON_MIN = 49
WANTED = re.compile(r"advanced|\becl\b|challenger", re.I)
SEASON = re.compile(r"\bS(\d{2})\b")
MIN_INTERVAL_S = 1.0
BLOCK_S = 100 * 60
MAX_BLOCKS = 30
DISCOVERY = 2
PLAYER_CAP = 600          # players whose history is read to find league competitions
HISTORY_MAX = 300         # matches of history per player
HISTORY_SINCE = 1_709_251_200.0  # 2024-03-01: older history pages are not read
# League competitions our webhook recorded (faceit_match_observations), the starting points.
SEEDS = {
    "75967955-d150-40d4-a663-a57fbc159994": "S59 EU Advanced Central - Regular Season",
    "b4bfe45d-7678-4530-87e3-76d454313529": "S59 NA Advanced Central - Regular Season",
    "3fcd146b-5be9-4862-9534-dc56a84af28b": "EU ECL S52 Cup 12 - Group 4",
    "d8d59556-962f-4ad9-a6e5-1fe25f19a03e": "EU ECL S52 Cup 12 - Group 1",
    "203869b2-7135-4a27-b52c-4b0e7f72d597": "EU ECL S52 Cup 12 - Group 2",
    "73d7fa30-6b91-44fb-a32a-2cdcb5230425": "EU ECL S52 Cup 12 - Group 3",
    "b6d4145b-1f97-4584-8bfe-aff90b064bff": "EU ECL S52 Cup 11 - Group 2",
    "b45cdb44-2bf1-4921-b559-327546b0d66d": "EU ECL S52 Cup 11 - Group 4",
}
STAT_KEYS = {"k": "Kills", "d": "Deaths", "a": "Assists", "adr": "ADR", "hs": "Headshots %", "fk": "First Kills",
             "ec": "Entry Count", "ew": "Entry Wins", "ck": "Clutch Kills", "ud": "Utility Damage", "mvp": "MVPs"}
# Analysis (fixed before any result).
HALF_LIFE_MAPS = 15.0
MIN_PLAYER_MAPS = 5
MIN_COVERAGE = 0.6
LINK_WINDOW_S = 24 * 3600.0
PL_LOCK = 0.30
PL_DEV_BLOCKS = 4
PL_GRID = (0.003, 0.01, 0.03, 0.1, 0.3, 1.0, 3.0)
PL_B = 20_000
PL_SEED = 20261111
FEATURES = ("kd", "adr", "kpr", "exp")


def wanted_championship(name: str) -> bool:
    m = SEASON.search(name or "")
    return bool(m and int(m.group(1)) >= SEASON_MIN and WANTED.search(name))


def team_key(name: str) -> str:
    """Mirror of the app's `teamKey` normalisation (src/lib/team-key.ts), without its alias table."""
    s = unicodedata.normalize("NFD", (name or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"\b(the|team|esports|gaming)\b", "", s)
    return re.sub(r"[^a-z0-9]", "", s)


class Proxy:
    """GET of a fixed FACEIT path through the app, authenticated with the workflow's OIDC token."""

    def __init__(self, app: str | None = None, min_interval: float = MIN_INTERVAL_S, sleep=time.sleep):
        self.app = app or os.environ["APP"]
        self.min_interval, self.sleep = min_interval, sleep
        self._tok, self._tok_at, self._last, self.requests, self.last_error = "", 0.0, 0.0, 0, ""

    def _token(self) -> str:
        if self._tok and time.time() - self._tok_at < 240:
            return self._tok
        req = urllib.request.Request(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=cs2-intelligence-cron-v1",
                                     headers={"Authorization": "bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})
        with urllib.request.urlopen(req, timeout=20) as r:
            self._tok, self._tok_at = json.load(r)["value"], time.time()
        return self._tok

    def get(self, path: str) -> tuple[int, object]:
        status, data = 0, None
        for wait in (0, 5, 20, 60, 180):
            if wait:
                self.sleep(wait)
            gap = self.min_interval - (time.time() - self._last)
            if gap > 0:
                self.sleep(gap)
            self._last = time.time()
            self.requests += 1
            try:
                req = urllib.request.Request(self.app, data=json.dumps({"action": "faceit", "path": path}).encode(), method="POST",
                                             headers={"Authorization": "Bearer " + self._token(), "Content-Type": "application/json", "Accept": "application/json",
                                                      # The site's edge refuses the default "Python-urllib" agent (HTTP 403, first run).
                                                      "User-Agent": "7x-ml-runner/1.0 (github-actions; cs2-ml.yml)"})
                with urllib.request.urlopen(req, timeout=40) as r:
                    body = json.load(r)
                status, data = int(body.get("status", 0)), body.get("data")
            except urllib.error.HTTPError as e:
                status, data = (-e.code, None)
                self.last_error = e.read(120).decode("utf-8", "replace").replace("\n", " ")
                if e.code == 401:
                    self._tok = ""
            except Exception:
                status, data = 0, None
            if status in (200, 400, 404):
                break
        return status, data


def _num(v) -> float | None:
    try:
        x = float(v)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def _faction(f: dict | None) -> dict:
    f = f or {}
    roster = f.get("roster") or f.get("players") or []
    return {"id": f.get("faction_id") or f.get("team_id"), "name": f.get("name") or f.get("nickname") or "",
            "roster": [p.get("player_id") for p in roster if isinstance(p, dict) and p.get("player_id")]}


def compact(match: dict, stats: dict | None) -> dict:
    """One finished match -> the fields the analysis uses (teams, rosters, per-map player stats)."""
    teams = match.get("teams") or {}
    t1, t2 = _faction(teams.get("faction1")), _faction(teams.get("faction2"))
    row = {"id": match.get("match_id"), "cid": match.get("competition_id"), "cname": match.get("competition_name"),
           "at": match.get("started_at") or match.get("scheduled_at"), "end": match.get("finished_at"), "bo": match.get("best_of"),
           "t1": t1, "t2": t2, "winner": (match.get("results") or {}).get("winner"), "maps": []}
    side = {pid: 1 for pid in t1["roster"]} | {pid: 2 for pid in t2["roster"]}
    for rnd in (stats or {}).get("rounds") or []:
        rs = rnd.get("round_stats") or {}
        players, scores = {}, {}
        for team in rnd.get("teams") or []:
            ps = [p for p in team.get("players") or [] if p.get("player_id")]
            by_id = 1 if team.get("team_id") == t1["id"] else 2 if team.get("team_id") == t2["id"] else None
            votes = [side.get(p["player_id"]) for p in ps]
            f = by_id or (1 if votes.count(1) > votes.count(2) else 2 if votes.count(2) > votes.count(1) else None)
            if f is None:
                continue
            scores[str(f)] = _num((team.get("team_stats") or {}).get("Final Score"))
            for p in ps:
                st = p.get("player_stats") or {}
                players[p["player_id"]] = {"f": f, **{k: _num(st.get(name)) for k, name in STAT_KEYS.items()}}
        rounds = _num(rs.get("Rounds")) or ((scores.get("1") or 0) + (scores.get("2") or 0)) or None
        if players and rounds:
            row["maps"].append({"map": rs.get("Map"), "rounds": rounds, "s": scores, "p": players})
    return row


def _load_state(path: str) -> dict:
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    return {"id": PLAYERS_ID, "status": "running", "orgOffset": 0, "orgDone": False, "champs": {}, "blocks": 0, "requests": 0,
            "matches": 0, "startedAt": time.time(), "notes": []}


def _save_state(path: str, state: dict) -> None:
    state["heartbeat"] = time.time()
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh)
    os.replace(tmp, path)


def read_rows(state_dir: str) -> list[dict]:
    path = os.path.join(state_dir, "matches.jsonl")
    if not os.path.exists(path):
        return []
    out = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                try:
                    out.append(json.loads(line))
                except json.JSONDecodeError:
                    continue  # a line cut by a crash: the match is fetched again
    return out


def collect(state_dir: str, client, budget_s: float = BLOCK_S, clock=time.time) -> dict:
    """One resumable block. Ends with state["status"]: running (more to do), collected, or stalled."""
    os.makedirs(state_dir, exist_ok=True)
    spath, mpath = os.path.join(state_dir, "state.json"), os.path.join(state_dir, "matches.jsonl")
    state = _load_state(spath)
    if state.get("discovery") != DISCOVERY:
        # v2 (2026-11-11): the first run found only the qualifiers; league competitions are seeded.
        state["discovery"], state["status"] = DISCOVERY, "running"
        for cid, name in SEEDS.items():
            state["champs"].setdefault(cid, {"name": name, "offset": 0, "done": False})
    if state["status"] in ("collected", "done"):
        return state
    state["status"] = "running"
    state["blocks"] += 1
    done = {r["id"] for r in read_rows(state_dir)}
    t0, ok0 = clock(), 0
    left = lambda: budget_s - (clock() - t0)
    note = lambda text: state["notes"].append(text) if text not in state["notes"] and len(state["notes"]) < 40 else None
    stop = False
    # 1) Championships of the ESEA organizer (oldest first; kept by name: season and division).
    while not state["orgDone"] and left() > 30:
        status, data = client.get(f"/organizers/{ORGANIZER}/championships?offset={state['orgOffset']}&limit=100")
        if status in (400, 404):
            note(f"lista de campeonatos parou no offset {state['orgOffset']} (HTTP {status})")
            state["orgDone"] = True
            break
        if status != 200:
            note(f"lista de campeonatos: HTTP {status} {getattr(client, 'last_error', '')}".strip())
            stop = True
            break
        ok0 += 1
        items = (data or {}).get("items") or []
        for it in items:
            cid, name = it.get("championship_id") or it.get("id"), it.get("name") or ""
            if cid and wanted_championship(name) and it.get("status") != "cancelled":
                state["champs"].setdefault(cid, {"name": name, "offset": 0, "done": False})
        state["orgOffset"] += len(items)
        state["orgDone"] = len(items) < 100
        _save_state(spath, state)
    # 2) Finished matches of each championship and their statistics; 3) the league competitions
    #    (regular season, playoffs) are NOT in the organizer's list, so they are found in the match
    #    history of the players seen in league matches (seeded with competitions our webhook saw).
    seen = state.setdefault("players", {})  # player id -> next history offset, -1 = read
    with open(mpath, "a", encoding="utf-8") as out:
        while not stop and left() > 30:
            for cid, c in list(state["champs"].items()):
                if stop or left() <= 30:
                    break
                league = "qualifier" not in c["name"].lower()
                while not c["done"] and not stop and left() > 30:
                    status, data = client.get(f"/championships/{cid}/matches?type=past&offset={c['offset']}&limit=100")
                    if status in (400, 404):
                        c["done"] = True
                        break
                    if status != 200:
                        note(f"jogos de {c['name']}: HTTP {status}")
                        stop = True
                        break
                    ok0 += 1
                    items = (data or {}).get("items") or []
                    page_done = True
                    for m in items:
                        mid = m.get("match_id")
                        if league:
                            for f in (m.get("teams") or {}).values():
                                for pid in _faction(f)["roster"]:
                                    seen.setdefault(pid, 0)
                        if not mid or mid in done or str(m.get("status", "")).upper() != "FINISHED":
                            continue
                        if left() <= 30:
                            page_done = False
                            break
                        status, stats = client.get(f"/matches/{mid}/stats")
                        if status not in (200, 404):
                            note(f"estatísticas: HTTP {status}")
                            page_done, stop = False, True
                            break
                        ok0 += 1
                        out.write(json.dumps(compact(m, stats if status == 200 else None), separators=(",", ":")) + "\n")
                        out.flush()
                        done.add(mid)
                        state["matches"] = len(done)
                        if len(done) % 50 == 0:
                            _save_state(spath, state)
                    if page_done:
                        c["offset"] += len(items)
                        c["done"] = len(items) < 100
                    _save_state(spath, state)
            if stop or left() <= 30:
                break
            read = sum(1 for o in seen.values() if o < 0)
            todo = [pid for pid, o in seen.items() if o >= 0][:max(0, min(40, PLAYER_CAP - read))]
            if not todo:
                break
            for pid in todo:
                while seen[pid] >= 0 and not stop and left() > 30:
                    status, data = client.get(f"/players/{pid}/history?game=cs2&offset={seen[pid]}&limit=100")
                    if status in (400, 404):
                        seen[pid] = -1
                        break
                    if status != 200:
                        note(f"histórico de jogador: HTTP {status}")
                        stop = True
                        break
                    ok0 += 1
                    items = (data or {}).get("items") or []
                    for it in items:
                        cid, name = it.get("competition_id"), it.get("competition_name") or ""
                        if cid and cid not in state["champs"] and wanted_championship(name):
                            state["champs"][cid] = {"name": name, "offset": 0, "done": False}
                    old = any((_ts(it.get("started_at")) or 0) < HISTORY_SINCE for it in items)
                    seen[pid] = -1 if len(items) < 100 or old or seen[pid] + 100 >= HISTORY_MAX else seen[pid] + 100
                if stop or left() <= 30:
                    break
            _save_state(spath, state)
    state["requests"] += getattr(client, "requests", 0)
    state["matches"] = len(done)
    players_done = not any(o >= 0 for o in state.get("players", {}).values()) or \
        sum(1 for o in state["players"].values() if o < 0) >= PLAYER_CAP
    if state["orgDone"] and all(c["done"] for c in state["champs"].values()) and players_done:
        state["status"] = "collected"
    elif ok0 == 0 or state["blocks"] >= MAX_BLOCKS:
        state["status"] = "stalled"  # a block without one good answer (or too many blocks): never loops
    _save_state(spath, state)
    return state


def collect_summary(state: dict) -> str:
    champs = state.get("champs", {})
    pl = state.get("players", {})
    return (f"jogadores FACEIT: status {state['status']}, bloco {state['blocks']}, históricos lidos {sum(1 for o in pl.values() if o < 0)}/{len(pl)}, {len(champs)} campeonatos "
            f"({sum(1 for c in champs.values() if c['done'])} lidos), {state.get('matches', 0)} jogos com estatística, "
            f"{state.get('requests', 0)} pedidos" + (f"; notas: {'; '.join(state['notes'][-4:])}" if state.get("notes") else ""))


# ---------------------------------------------------------------- analysis

def _ts(iso_or_epoch) -> float | None:
    if isinstance(iso_or_epoch, (int, float)):
        return float(iso_or_epoch)
    try:
        import datetime as dt
        return dt.datetime.fromisoformat(str(iso_or_epoch).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


class Form:
    """Exponentially weighted per-round form of each player, one update per map played."""

    def __init__(self, half_life: float = HALF_LIFE_MAPS):
        self.alpha = 1 - 0.5 ** (1 / half_life)
        self.p: dict[str, dict] = {}

    def add_map(self, mp: dict) -> None:
        rounds = mp["rounds"]
        for pid, s in mp["p"].items():
            if s.get("k") is None or s.get("d") is None:
                continue
            cur = self.p.setdefault(pid, {"n": 0, "kd": 0.0, "kpr": 0.0, "adr": None})
            vals = {"kd": (s["k"] - s["d"]) / rounds, "kpr": s["k"] / rounds}
            a = 1.0 if cur["n"] == 0 else self.alpha
            for k, v in vals.items():
                cur[k] = (1 - a) * cur[k] + a * v
            if s.get("adr") is not None:
                cur["adr"] = s["adr"] if cur["adr"] is None else (1 - self.alpha) * cur["adr"] + self.alpha * s["adr"]
            cur["n"] += 1

    def team(self, roster: list[str]) -> dict | None:
        """Mean form of the roster's players with enough maps; None below the coverage floor."""
        known = [self.p[pid] for pid in roster if pid in self.p and self.p[pid]["n"] >= MIN_PLAYER_MAPS]
        if not roster or len(known) / len(roster) < MIN_COVERAGE:
            return None
        adr = [k["adr"] for k in known if k["adr"] is not None]
        return {"kd": float(np.mean([k["kd"] for k in known])), "kpr": float(np.mean([k["kpr"] for k in known])),
                "adr": float(np.mean(adr)) if adr else None, "exp": float(np.mean([math.log1p(k["n"]) for k in known]))}


def asof_features(rows: list[dict], embargo: float = EMBARGO) -> dict[str, dict]:
    """match id -> {at, k1, k2, f: team1 - team2 form differences or None}. A match only feeds the
    form of LATER matches, and only once it ended more than the embargo before their start."""
    ready = []
    for r in rows:
        at = _ts(r.get("at"))
        if at is None or not r.get("id"):
            continue
        end = _ts(r.get("end")) or at + 3 * 3600
        ready.append((at, max(end, at), r))
    by_start = sorted(ready, key=lambda x: (x[0], x[2]["id"]))
    by_end = sorted(ready, key=lambda x: (x[1], x[2]["id"]))
    form, j, out = Form(), 0, {}
    for at, _, r in by_start:
        while j < len(by_end) and by_end[j][1] <= at - embargo:
            for mp in by_end[j][2].get("maps") or []:
                form.add_map(mp)
            j += 1
        a, b = form.team(r["t1"]["roster"]), form.team(r["t2"]["roster"])
        f = None
        if a and b:
            f = {k: (a[k] - b[k]) if a[k] is not None and b[k] is not None else 0.0 for k in FEATURES}
        out[r["id"]] = {"at": at, "k1": team_key(r["t1"]["name"]), "k2": team_key(r["t2"]["name"]), "f": f}
    return out


def link(fixtures: list, feats: dict[str, dict], window: float = LINK_WINDOW_S) -> dict[str, dict]:
    """Our fixture id -> its player-form differences oriented to OUR team 1. Same two teams and
    exactly one FACEIT match within the window; anything ambiguous is left out."""
    by_pair = defaultdict(list)
    for mid, f in feats.items():
        if f["k1"] and f["k2"] and f["k1"] != f["k2"]:
            by_pair[frozenset((f["k1"], f["k2"]))].append((f["at"], mid))
    out = {}
    for m in fixtures:
        if not m.key_a or not m.key_b or m.key_a == m.key_b:
            continue
        near = [(at, mid) for at, mid in by_pair.get(frozenset((m.key_a, m.key_b)), []) if abs(at - m.at) <= window]
        if len(near) != 1:
            continue
        f = feats[near[0][1]]
        sign = 1.0 if f["k1"] == m.key_a else -1.0
        out[m.id] = {"faceit": near[0][1], "f": None if f["f"] is None else {k: sign * v for k, v in f["f"].items()}}
    return out


def _logit(p: np.ndarray) -> np.ndarray:
    p = np.clip(np.asarray(p, dtype=float), EPS, 1 - EPS)
    return np.log(p / (1 - p))


def _fit(X, y, C):
    return LogisticRegression(fit_intercept=False, C=C, max_iter=2000).fit(X, y)


def _choose(X, y, at, cut):
    edges = [int(cut * (0.4 + 0.6 * k / PL_DEV_BLOCKS)) for k in range(PL_DEV_BLOCKS + 1)]
    score = {}
    for C in PL_GRID:
        parts = []
        for lo, hi in zip(edges[:-1], edges[1:]):
            tr = int(np.searchsorted(at[:lo], at[lo] - EMBARGO, side="left")) if lo < len(at) else 0
            if tr < 50 or hi <= lo:
                continue
            parts.append((_ll(_fit(X[:tr], y[:tr], C).predict_proba(X[lo:hi])[:, 1], y[lo:hi]), hi - lo))
        score[C] = float(sum(a * b for a, b in parts) / max(1, sum(b for _, b in parts))) if parts else float("inf")
    return min(score, key=score.get)


def stack_test(at: np.ndarray, y: np.ndarray, base: np.ndarray, F: np.ndarray, B: int = PL_B, alpha_adj: float = 0.0125) -> dict:
    """Does F (antisymmetric columns, 0 where unknown) add to `base`? Locked last 30%, read once."""
    order = np.argsort(at, kind="stable")
    at, y, base, F = at[order], y[order].astype(float), base[order], F[order]
    n = len(y)
    cut = int(n * (1 - PL_LOCK))
    scale = F[:cut].std(axis=0)
    scale[scale == 0] = 1.0
    z = _logit(base)
    Xb, Xf = z[:, None], np.column_stack([z, F / scale])
    tr = int(np.searchsorted(at[:cut], at[cut] - EMBARGO, side="left"))
    yl = y[cut:]
    out = {"n": int(n), "dev": int(cut), "locked": int(n - cut), "trainRows": tr, "lockedFrom": _iso(at[cut]), "to": _iso(at[-1]),
           "base": metrics(np.clip(base[cut:], EPS, 1 - EPS), yl)}
    preds = {}
    for name, X in (("recalibrado", Xb), ("com_jogadores", Xf)):
        C = _choose(X, y, at, cut)
        model = _fit(X[:tr], y[:tr], C)
        p = model.predict_proba(X[cut:])[:, 1]
        preds[name] = p
        out[name] = {"C": C, "coef": [round(float(c), 4) for c in model.coef_[0]], "locked": metrics(p, yl),
                     "vsBase": paired_bootstrap(base[cut:], p, yl, B=B, seed=PL_SEED, alpha_adj=alpha_adj)}
    # The players' own contribution, apart from a mere recalibration of the base forecast.
    out["playersVsRecalibrated"] = paired_bootstrap(preds["recalibrado"], preds["com_jogadores"], yl, B=B, seed=PL_SEED, alpha_adj=alpha_adj)
    v = out["com_jogadores"]["vsBase"]
    out["passes"] = bool(v["mean"] is not None and v["mean"] < 0 and v["hiAdj"] < 0)
    return out


def analyze(payload: dict, state_dir: str, folds: int = 8, trials: int = 30, workers: int | None = None, B: int = PL_B,
            forecasts=None) -> dict:
    from . import data as D
    t0 = time.time()
    rows = read_rows(state_dir)
    feats = asof_features(rows)
    fixtures = D.finished(payload)
    linked = link(fixtures, feats)
    known = {mid: v for mid, v in linked.items() if v["f"] is not None}
    out = {"id": PLAYERS_ID, "faceitMatches": len(rows), "withStats": sum(1 for r in rows if r.get("maps")),
           "maps": sum(len(r.get("maps") or []) for r in rows), "players": len({p for r in rows for mp in r.get("maps") or [] for p in mp["p"]}),
           "fixtures": len(fixtures), "linked": len(linked), "linkedWithForm": len(known),
           "rules": {"halfLifeMaps": HALF_LIFE_MAPS, "minPlayerMaps": MIN_PLAYER_MAPS, "minCoverage": MIN_COVERAGE, "embargoHours": EMBARGO / 3600,
                     "lock": PL_LOCK, "features": list(FEATURES)},
           "status": "pesquisa (parte trancada lida uma vez); nunca registra, promove ou exibe"}
    # What was collected and why it does or does not meet our fixtures (always reported).
    names = defaultdict(int)
    for r in rows:
        names[str(r.get("cname"))] += 1
    ats = sorted(f["at"] for f in feats.values())
    ours = {frozenset((m.key_a, m.key_b)) for m in fixtures if m.key_a and m.key_b}
    our_keys = {k for m in fixtures for k in (m.key_a, m.key_b) if k}
    their_keys = {k for f in feats.values() for k in (f["k1"], f["k2"]) if k}
    out["diagnostic"] = {
        "championships": sorted(names.items(), key=lambda kv: -kv[1])[:20],
        "from": _iso(ats[0]) if ats else None, "to": _iso(ats[-1]) if ats else None,
        "bestOf": sorted({str(r.get("bo")) for r in rows}),
        "teamsFaceit": len(their_keys), "teamsAlsoOurs": len(their_keys & our_keys),
        "pairsAlsoOurs": sum(1 for f in feats.values() if frozenset((f["k1"], f["k2"])) in ours),
        "sampleTeams": sorted(their_keys)[:25],
    }
    if len(linked) < 400:
        out["status"] = "poucos jogos ligados para o teste"
        return out
    if forecasts is None:
        from .market import base_forecasts
        forecasts = base_forecasts(payload, set(linked), folds=folds, trials=trials, workers=workers)
    idx, t, y, ids, probs, lo0 = forecasts
    at = np.asarray(t, dtype=float)[idx]
    yy = np.asarray(y, dtype=float)[idx]
    F = np.array([[(linked[str(ids[i])]["f"] or {}).get(k, 0.0) for k in FEATURES] for i in idx], dtype=float)
    rel = np.array([i - lo0 for i in idx])
    out["tested"] = len(idx)
    out["tests"] = {name: stack_test(at, yy, np.asarray(p)[rel], F, B=B) for name, p in probs.items() if name in ("elo", "lgbm")}
    out["passes"] = bool(out["tests"].get("lgbm", {}).get("passes"))
    out["seconds"] = round(time.time() - t0, 1)
    return out


def summary(rep: dict) -> str:
    lines = [f"jogadores FACEIT: {rep.get('faceitMatches')} jogos ({rep.get('withStats')} com estatística, {rep.get('maps')} mapas, "
             f"{rep.get('players')} jogadores); nossos jogos ligados {rep.get('linked')}, com forma dos dois times {rep.get('linkedWithForm')}"]
    d = rep.get("diagnostic")
    if d:
        lines.append(f"coleta de {d['from']} a {d['to']}, formatos {d['bestOf']}; times na FACEIT {d['teamsFaceit']}, com o mesmo nome nos nossos {d['teamsAlsoOurs']}, "
                     f"pares que existem nos nossos jogos {d['pairsAlsoOurs']}")
        lines.append("campeonatos: " + "; ".join(f"{n} ({c})" for n, c in d["championships"]))
        lines.append("times (amostra): " + ", ".join(d["sampleTeams"]))
    if "tests" not in rep:
        return "\n".join(lines) + "\n" + str(rep.get("status"))
    for name, t in rep["tests"].items():
        b, c, v, pv = t["base"], t["com_jogadores"], t["com_jogadores"]["vsBase"], t["playersVsRecalibrated"]
        lines.append(f"{name:<6} base logloss {b['logloss']:.5f} acerto {b['accuracy']:.4f} | com jogadores {c['locked']['logloss']:.5f} "
                     f"acerto {c['locked']['accuracy']:.4f}  vs base {v['mean']:+.5f} [IC95 {v['lo95']:+.5f}; {v['hi95']:+.5f}] "
                     f"limite corrigido {v['hiAdj']:+.5f}  {'PASSA' if t['passes'] else 'nao passa'}  ({t['locked']} trancados)")
        lines.append(f"       jogadores vs base recalibrada {pv['mean']:+.5f} [IC95 {pv['lo95']:+.5f}; {pv['hi95']:+.5f}]  coef {c['coef']}")
    return "\n".join(lines)


# ---------------------------------------------------------------- in-model test (pre-registered 2026-11-11, ~22h30 UTC)

def _fold(args):
    """One walk-forward block: LightGBM v1 and LightGBM v1 + player form, SAME hyperparameters
    (chosen on the v1 features inside the training window), same rows, no calibrator for either."""
    import lightgbm as lgb

    from .models import V1_IDX
    from .walkforward import _choose
    k, X, Xs, y, F, has, tr, lo, hi, trials, budget_s, threads = args
    params = {a: b for a, b in _choose("lgbm", X[:tr], y[:tr], trials, budget_s).items() if a not in ("calib", "rev")}
    Xb, Xbs = X[:, V1_IDX], Xs[:, V1_IDX]
    sets = {"base": (Xb, Xbs), "jogadores": (np.column_stack([Xb, F, has]), np.column_stack([Xbs, -F, has]))}
    out = {}
    for name, (A, As) in sets.items():
        p = {"objective": "binary", "verbose": -1, "seed": 7, "deterministic": True, "num_threads": threads, **params}
        rounds = int(p.pop("num_boost_round", 300))
        m = lgb.train(p, lgb.Dataset(np.vstack([A[:tr], As[:tr]]), np.concatenate([y[:tr], 1 - y[:tr]])), num_boost_round=rounds)
        out[name] = 0.5 * (m.predict(A[lo:hi]) + 1 - m.predict(As[lo:hi]))  # orientation-averaged
    return k, out, params


def train_test(payload: dict, state_dir: str, folds: int = 8, trials: int = 30, workers: int | None = None, B: int = PL_B,
               linked: dict | None = None, budget_s: float = 600.0) -> dict:
    """Does player form help when it is a FEATURE of the model (not a correction on top)?"""
    from concurrent.futures import ProcessPoolExecutor

    from . import data as D
    from .market import MIN_TRAIN
    from .models import _swapped
    from .pipeline import _matrix
    from .walkforward import train_rows
    t0 = time.time()
    if linked is None:
        linked = link(D.finished(payload), asof_features(read_rows(state_dir)))
    _, X, y, ids, t = _matrix(payload)
    n = len(y)
    F, has = np.zeros((n, len(FEATURES))), np.zeros((n, 1))
    for i, mid in enumerate(ids):
        f = (linked.get(str(mid)) or {}).get("f")
        if f:
            F[i], has[i] = [f[k] for k in FEATURES], 1.0
    need = min(MIN_TRAIN, n // 5)
    known = [i for i in range(n) if has[i, 0] and train_rows(t, i) >= need]
    out = {"id": PLAYERS_ID + "/in-model", "rows": int(n), "withForm": int(has.sum()), "tested": len(known),
           "status": "pesquisa (parte trancada lida uma vez); nunca registra, promove ou exibe"}
    if len(known) < 400:
        out["status"] = "poucos jogos com forma para o teste"
        return out
    lo0 = known[0]
    edges = [lo0 + (n - lo0) * k // folds for k in range(folds + 1)]
    blocks = [(lo, hi) for lo, hi in zip(edges[:-1], edges[1:]) if hi > lo]
    cpus = os.cpu_count() or 2
    workers = workers or int(os.environ.get("WF_WORKERS") or min(len(blocks), cpus))
    threads = max(1, cpus // max(1, min(workers, len(blocks))))
    Xs = _swapped(X)
    jobs = [(k, X, Xs, y, F, has, train_rows(t, lo), lo, hi, trials, budget_s, threads) for k, (lo, hi) in enumerate(blocks)]
    if workers <= 1:
        done = [_fold(j) for j in jobs]
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            done = list(pool.map(_fold, jobs))
    done.sort(key=lambda d: d[0])
    base = np.concatenate([d[1]["base"] for d in done])
    aug = np.concatenate([d[1]["jogadores"] for d in done])
    rel = np.array(known) - lo0
    yy, tt = np.asarray(y, dtype=float)[known], np.asarray(t, dtype=float)[known]
    b, a = np.clip(base[rel], EPS, 1 - EPS), np.clip(aug[rel], EPS, 1 - EPS)
    cut = int(len(known) * (1 - PL_LOCK))
    part = lambda sl, adj: {"n": int(len(yy[sl])), "base": metrics(b[sl], yy[sl]), "jogadores": metrics(a[sl], yy[sl]),
                            "vsBase": paired_bootstrap(b[sl], a[sl], yy[sl], B=B, seed=PL_SEED, alpha_adj=adj)}
    # Second reading of the same final period (the stacking test read it first): alpha 0.025 / 2.
    out.update({"folds": len(blocks), "trials": trials, "workers": workers, "threads": threads, "lockedFrom": _iso(tt[cut]), "to": _iso(tt[-1]),
                "locked": part(slice(cut, None), 0.0125), "allOutOfSample": part(slice(None), 0.0125),
                "seconds": round(time.time() - t0, 1)})
    v = out["locked"]["vsBase"]
    out["passes"] = bool(v["mean"] is not None and v["mean"] < 0 and v["hiAdj"] < 0)
    return out


def train_summary(rep: dict) -> str:
    if "locked" not in rep:
        return "jogadores no modelo: " + str(rep.get("status"))
    lines = [f"jogadores no modelo: {rep['tested']} jogos fora da amostra com forma, {rep['folds']} blocos, {rep['workers']} processos x {rep['threads']} linhas, {rep['seconds']} s"]
    for name, key in (("trancado", "locked"), ("todos", "allOutOfSample")):
        p, v = rep[key], rep[key]["vsBase"]
        lines.append(f"{name:<9} n {p['n']}  lgbm v1 logloss {p['base']['logloss']:.5f} acerto {p['base']['accuracy']:.4f} | com jogadores {p['jogadores']['logloss']:.5f} "
                     f"acerto {p['jogadores']['accuracy']:.4f}  diferença {v['mean']:+.5f} [IC95 {v['lo95']:+.5f}; {v['hi95']:+.5f}] limite corrigido {v['hiAdj']:+.5f}")
    lines.append("PASSA" if rep["passes"] else "nao passa")
    return "\n".join(lines)


# ---------------------------------------------------------------- prospective shadow (pre-registered 2026-11-11, ~23h UTC)

LIVE_PLAYERS = "lgbm-players-v1"
LIVE_BASE = "lgbm-players-v1/base"
ROSTER_MAX_AGE_S = 45 * 86400.0


def refresh(state_dir: str, client, budget_s: float = 240.0, clock=time.time) -> dict:
    """New finished matches of the CURRENT season's competitions (highest season number among the
    known ones, plus the seeds). Reads the first page and from the last known offset on, so it works
    whether the list is newest-first or oldest-first; stops on a page without anything new."""
    spath, mpath = os.path.join(state_dir, "state.json"), os.path.join(state_dir, "matches.jsonl")
    state = _load_state(spath)
    done = {r["id"] for r in read_rows(state_dir)}
    seasons = [int(m.group(1)) for c in state["champs"].values() if (m := SEASON.search(c["name"]))]
    top = max(seasons) if seasons else 0
    current = [(cid, c) for cid, c in state["champs"].items()
               if "qualifier" not in c["name"].lower() and ((m := SEASON.search(c["name"])) and int(m.group(1)) == top or cid in SEEDS)]
    t0, added, asked = clock(), 0, 0
    with open(mpath, "a", encoding="utf-8") as out:
        for cid, c in current:
            offsets, seen_off = [0, (int(c.get("offset", 0)) // 100) * 100], set()
            while offsets and clock() - t0 < budget_s:
                off = offsets.pop(0)
                if off in seen_off:
                    continue
                seen_off.add(off)
                status, data = client.get(f"/championships/{cid}/matches?type=past&offset={off}&limit=100")
                asked += 1
                if status != 200:
                    break
                items = (data or {}).get("items") or []
                new = [m for m in items if m.get("match_id") and m["match_id"] not in done and str(m.get("status", "")).upper() == "FINISHED"]
                for m in new:
                    if clock() - t0 >= budget_s:
                        break
                    st, stats = client.get(f"/matches/{m['match_id']}/stats")
                    asked += 1
                    if st not in (200, 404):
                        break
                    out.write(json.dumps(compact(m, stats if st == 200 else None), separators=(",", ":")) + "\n")
                    out.flush()
                    done.add(m["match_id"])
                    added += 1
                if len(items) == 100 and (new or off > 0):
                    offsets.append(off + 100)
                if off > 0:
                    c["offset"] = max(int(c.get("offset", 0)), off + len(items))
    state["matches"] = len(done)
    _save_state(spath, state)
    return {"competitions": len(current), "season": top, "added": added, "requests": asked}


def current_form(rows: list[dict], now: float, embargo: float = EMBARGO) -> dict[str, dict]:
    """team key -> player-form of its LAST known roster (a lineup at most 45 days old), using only
    maps that ended more than the embargo before `now`."""
    form, last = Form(), {}
    for r in sorted(rows, key=lambda r: _ts(r.get("at")) or 0):
        at = _ts(r.get("at"))
        if at is None or at >= now:
            continue
        end = _ts(r.get("end")) or at + 3 * 3600
        if max(end, at) <= now - embargo:
            for mp in r.get("maps") or []:
                form.add_map(mp)
        for t in (r["t1"], r["t2"]):
            if t["roster"] and now - at <= ROSTER_MAX_AGE_S:
                last[team_key(t["name"])] = t["roster"]
    out = {}
    for key, roster in last.items():
        f = form.team(roster)
        if key and f:
            out[key] = f
    return out


def prospective(payload: dict, state_dir: str, now: float | None = None, trials: int = 30, horizon_h: float = 26,
                rows: list[dict] | None = None, budget_s: float = 300.0) -> list[dict]:
    """Forecasts of the upcoming fixtures whose two teams have a known player form, by LightGBM v1
    + player form and by its paired base (same data, same hyperparameters). Recorded as research
    shadows; never a pick."""
    import lightgbm as lgb

    from . import data as D
    from .features import FEATURE_NAMES, build
    from .models import V1_IDX, _swapped
    from .pipeline import fit_mask
    from .walkforward import _choose
    now = now or time.time()
    rows = read_rows(state_dir) if rows is None else rows
    hist = D.finished(payload)
    ups = [m for m in D.upcoming(payload) if now + 60 < m.at <= now + horizon_h * 3600]
    ups_by_id = {m.id: m for m in ups}
    cur = current_form(rows, now)
    target = {}
    for m in ups:
        a, b = cur.get(m.key_a), cur.get(m.key_b)
        if a and b and m.key_a != m.key_b:
            target[m.id] = [(a[k] - b[k]) if a[k] is not None and b[k] is not None else 0.0 for k in FEATURES]
    done = {(r["match_id"], r["model_version"]) for r in payload.get("recorded", [])}
    target = {mid: f for mid, f in target.items() if (mid, LIVE_PLAYERS) not in done}
    if not target:
        return []
    linked = link(hist, asof_features(rows))
    X, y, ids, times, tX, tids = build(hist, targets=ups, vrs=D.vrs(payload), as_of=now, maps=D.maps(payload))
    X, y, times, tX = np.array(X, dtype=float), np.array(y, dtype=float), np.array(times), np.array(tX, dtype=float)
    F, has = np.zeros((len(y), len(FEATURES))), np.zeros((len(y), 1))
    for i, mid in enumerate(ids):
        f = (linked.get(str(mid)) or {}).get("f")
        if f:
            F[i], has[i] = [f[k] for k in FEATURES], 1.0
    keep = fit_mask(times, now)
    X, y, F, has = X[keep], y[keep], F[keep], has[keep]
    todo = [i for i, mid in enumerate(tids) if mid in target]
    tF = np.array([target[tids[i]] for i in todo], dtype=float)
    tx, txs = tX[todo], _swapped(tX[todo])
    params = {a: b for a, b in _choose("lgbm", X, y, trials, budget_s).items() if a not in ("calib", "rev")}
    Xs = _swapped(X)
    Xb, Xbs = X[:, V1_IDX], Xs[:, V1_IDX]
    one = np.ones((len(todo), 1))
    sets = {LIVE_BASE: (Xb, Xbs, tx[:, V1_IDX], txs[:, V1_IDX]),
            LIVE_PLAYERS: (np.column_stack([Xb, F, has]), np.column_stack([Xbs, -F, has]),
                           np.column_stack([tx[:, V1_IDX], tF, one]), np.column_stack([txs[:, V1_IDX], -tF, one]))}
    out = []
    for version, (A, As, T, Ts) in sets.items():
        p = {"objective": "binary", "verbose": -1, "seed": 7, "deterministic": True, "num_threads": max(1, (os.cpu_count() or 2) // 2), **params}
        rounds = int(p.pop("num_boost_round", 300))
        m = lgb.train(p, lgb.Dataset(np.vstack([A, As]), np.concatenate([y, 1 - y])), num_boost_round=rounds)
        prob = np.clip(0.5 * (m.predict(T) + 1 - m.predict(Ts)), 0.001, 0.999)
        for j, i in enumerate(todo):
            out.append({"match_id": tids[i], "model_version": version, "team1_prob": round(float(prob[j]), 6), "data_cutoff_at": _iso(now - EMBARGO),
                        "snapshot": snapshot(ups_by_id[tids[i]], now),
                        "features": {**{k: round(float(v), 5) for k, v in zip(FEATURES, tF[j])}, "elo_p": round(float(tx[j][FEATURE_NAMES.index("elo_p")]), 5)}})
    return out
