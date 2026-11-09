"""python -m cs2ml.cli {train|predict|evaluate} <dataset.json> <out.json> [code_sha]"""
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
    else:
        raise SystemExit("comando desconhecido")
    with open(dst, "w", encoding="utf-8") as fh:
        json.dump(out, fh)


if __name__ == "__main__":
    main()
