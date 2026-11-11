"""python -m cs2ml.cli {train|predict|evaluate|walkforward|search|market} <dataset.json> <out.json> [code_sha]"""
import json
import sys

from . import data as D
from .pipeline import evaluate, predict, train


def main() -> None:
    cmd, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    payload = D.load(src)
    # Market prices are for evaluate only: they never reach train or predict (odds independence).
    if cmd != "evaluate":
        payload.pop("marketClose", None)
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
        import os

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
        import os

        from .market import MK_FOLDS, MK_TRIALS, run, summary
        market = os.environ.get("WF_MARKET") or "../docs/research/data/polymarket-linked-fixtures-2026-09-26_2026-11-09.csv"
        out = run(payload, market, folds=int(os.environ.get("MK_FOLDS") or MK_FOLDS), trials=int(os.environ.get("MK_TRIALS") or MK_TRIALS))
        print(summary(out))
    elif cmd == "search":
        # Heavy feature search in resumable blocks (self-hosted runner only); a report, never a model.
        import os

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
