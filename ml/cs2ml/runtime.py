"""One thread budget for the runner (re-audit item 18, 2026-11-14).

The walk-forward ran 6 processes x 2 LightGBM threads, plus a BLAS pool of every core in each
process, on the owner's runner: more threads than cores (oversubscription). Now:
- the CLI caps the BLAS/OpenMP pools at one thread per process BEFORE numpy is imported (the
  parallelism lives in the processes and in LightGBM's own `num_threads`, which is part of each
  model's spec and is not changed here);
- `threads()` is the budget of the machine (all cores by default, the owner allowed the whole
  notebook; `CS2ML_THREADS` overrides it), and the walk-forward runs threads() // 2 workers
  (2 LightGBM threads each), so processes x threads never exceed it.
"""
from __future__ import annotations

import os
import platform

BLAS_VARS = ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "VECLIB_MAXIMUM_THREADS")
LGBM_THREADS = 2  # num_threads of every LightGBM model spec (models.py, search.py)
SEEDS = {"lightgbm": 7, "optuna": 11, "bootstrap": 20261105}


def cpu_count() -> int:
    return max(1, os.cpu_count() or 2)


def threads() -> int:
    """Thread budget of this run: CS2ML_THREADS when set to a positive integer, else every core."""
    try:
        n = int(os.environ.get("CS2ML_THREADS") or 0)
    except ValueError:
        n = 0
    return max(1, n if n > 0 else cpu_count())


def cap_blas(n: int = 1) -> None:
    """One BLAS/OpenMP thread per process unless the caller already chose; call before numpy."""
    for k in BLAS_VARS:
        os.environ.setdefault(k, str(n))


def walkforward_workers() -> int:
    return max(1, threads() // LGBM_THREADS)


def repro() -> dict:
    """What a run needs to be replayed: library versions, seeds and the thread budget."""
    out = {"python": platform.python_version(), "seeds": dict(SEEDS), "threads": threads(), "lgbmThreads": LGBM_THREADS,
           "blas": {k: os.environ.get(k) for k in BLAS_VARS}}
    for mod in ("numpy", "sklearn", "lightgbm", "optuna"):
        try:
            out[mod] = __import__(mod).__version__
        except Exception:  # noqa: BLE001 - optional library
            out[mod] = None
    return out
