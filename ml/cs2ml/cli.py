"""python -m cs2ml.cli {train|predict|evaluate|walkforward|search|market|contextual|contextual-live|selection|players-collect|players} <dataset.json> <out.json> [code_sha]"""
import json
import os
import sys

# Re-audit item 18: one BLAS/OpenMP thread per process, set before numpy is imported (runtime.py).
from . import runtime as _runtime

_runtime.cap_blas()

from . import data as D  # noqa: E402
from .pipeline import evaluate, predict, train  # noqa: E402


def main() -> None:
    cmd, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    # `players-collect` takes a state directory, not a dataset.
    payload = {} if cmd == "players-collect" else D.load(src)
    # Market prices are for evaluate only: they never reach train or predict (odds independence).
    if cmd != "evaluate":
        payload.pop("marketClose", None)
    # Incident 2026-11-14: a truncated or stale history must never feed a model or a recorded forecast.
    if cmd in ("train", "predict", "contextual-live", "players-live"):
        problem = D.history_problem(payload)
        if problem:
            raise SystemExit(f"cs2ml {cmd}: {problem}; nada foi treinado ou gravado")
    if cmd == "train":
        out = train(payload, sys.argv[4] if len(sys.argv) > 4 else "0000000")
    elif cmd == "predict":
        # Hash of the scored history the forecasts were fitted on (quant review 2026-11-09):
        # two predicts with the same hash saw the same results.
        hist = D.finished(payload)
        out = {"rows": predict(payload, payload.get("versions", [])), "dataHash": D.data_hash(hist), "finishedN": len(hist)}
    elif cmd == "evaluate":
        out = evaluate(payload)
    elif cmd == "walkforward":
        # Heavy retrospective validation (self-hosted runner only); reported, never registered.
        from .walkforward import WF_FOLDS, WF_TRIALS, summary, walkforward
        trials = int(os.environ.get("WF_TRIALS") or WF_TRIALS)
        # Time cap of one search: generous, so a bigger trial count is not cut short.
        # Historical Polymarket prices linked to our fixtures (research data in the repository).
        market = os.environ.get("WF_MARKET") or "../docs/research/data/polymarket-linked-fixtures-2026-09-26_2026-11-09.csv"
        out = walkforward(payload, folds=int(os.environ.get("WF_FOLDS") or WF_FOLDS), trials=trials, budget_s=max(900.0, trials * 8.0),
                          market_path=market if os.path.exists(market) else None)
        print(summary(out))
        for m in out["models"].values():
            for f in m.get("perFold", []):
                f.pop("p", None)
    elif cmd == "market":
        # Market-anchored correction (self-hosted runner only); a report, never a model.
        from .market import MK_FOLDS, MK_TRIALS, run, summary
        market = os.environ.get("WF_MARKET") or "../docs/research/data/polymarket-linked-fixtures-2026-09-26_2026-11-09.csv"
        out = run(payload, market, folds=int(os.environ.get("MK_FOLDS") or MK_FOLDS), trials=int(os.environ.get("MK_TRIALS") or MK_TRIALS))
        print(summary(out))
    elif cmd == "contextual":
        # Pre-registered ablation of the Contextual/Critical/Final hypothesis (re-audit item 20; a report,
        # never a model; docs/research/contextual-critic-preregistro.md). Test read once.
        from .contextual import study
        out = study(payload)
        print("contextual: " + out["decision"])
    elif cmd == "selection":
        # Pre-registered study: is there a useful segment with 85 % accuracy, and is it profitable at the
        # real price? (docs/research/selecao-85-preregistro.md; a report, never a model; test read once).
        from .selection import study as selection_study
        market = os.environ.get("WF_MARKET") or "../docs/research/data/polymarket-linked-fixtures-2026-09-26_2026-11-09.csv"
        out = selection_study(payload, market if os.path.exists(market) else None)
        print("seleção 85%: " + out["decision"])
    elif cmd == "contextual-live":
        # The variants that passed that pre-registered test, recorded as research shadows of the upcoming
        # fixtures (fixed names; never a pick, a gate or a vote). Same insert path as the players shadow.
        from .contextual import prospective
        rows = prospective(payload)
        print(f"contextual (previsão): {len(rows)} linhas")
        out = {"action": "research_forecasts", "rows": rows, "dataHash": D.data_hash(D.finished(payload)),
               "codeSha": os.environ.get("CODE_SHA", "")[:12], "runId": os.environ.get("RUN_ID", "")}
    elif cmd == "players-collect":
        # One resumable block of the FACEIT player-statistics collection (self-hosted runner only).
        from .players import Proxy, collect, collect_summary
        out = collect(src, Proxy(), budget_s=float(os.environ.get("FACEIT_BLOCK_MIN") or 100) * 60)
        print(collect_summary(out))
        print("PLAYERS_STATUS=" + str(out.get("status")))
        out = {k: v for k, v in out.items() if k != "champs"} | {"championships": len(out.get("champs", {}))}
    elif cmd == "players":
        # Does player form add to our forecast? A report, never a model.
        from .players import analyze, summary
        out = analyze(payload, os.environ["FACEIT_STATE_DIR"])
        print(summary(out))
    elif cmd == "players-train":
        # Player form as a model feature (self-hosted runner only); a report, never a model.
        from .players import train_summary, train_test
        out = train_test(payload, os.environ["FACEIT_STATE_DIR"])
        print(train_summary(out))
    elif cmd == "players-live":
        # Prospective shadow: refresh the current season's matches, then forecast the upcoming
        # fixtures with LightGBM v1 + player form and its paired base (research rows, never a pick).
        from .players import Proxy, prospective, refresh
        state = os.environ["FACEIT_STATE_DIR"]
        try:
            print("jogadores (atualização):", refresh(state, Proxy()))
        except Exception as e:  # the forecast still runs on what is on disk
            print("jogadores (atualização) falhou:", str(e)[:120])
        rows = prospective(payload, state)
        print(f"jogadores (previsão): {len(rows) // 2} jogos")
        out = {"action": "research_forecasts", "rows": rows, "codeSha": os.environ.get("CODE_SHA", "")[:12], "runId": os.environ.get("RUN_ID", "")}
    elif cmd == "search":
        # Heavy feature search in resumable blocks (self-hosted runner only); a report, never a model.
        from .search import report, run_search, summary
        market = os.environ.get("WF_MARKET") or "../docs/research/data/polymarket-linked-fixtures-2026-09-26_2026-11-09.csv"
        state = run_search(payload, os.environ["SEARCH_STATE_DIR"], market_path=market if os.path.exists(market) else None,
                           total_s=float(os.environ.get("SEARCH_TOTAL_HOURS") or 8) * 3600, block_s=float(os.environ.get("SEARCH_BLOCK_MIN") or 105) * 60)
        print(summary(state))
        print("SEARCH_STATUS=" + str(state.get("status")))
        out = report(state)
    else:
        raise SystemExit("comando desconhecido")
    with open(dst, "w", encoding="utf-8") as fh:
        json.dump(out, fh)


if __name__ == "__main__":
    main()
