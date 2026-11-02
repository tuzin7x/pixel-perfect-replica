#!/usr/bin/env python3
"""Local, offline Awpy -> CS2 Intelligence report. Never uploads .dem files.

Python >=3.11: pip install awpy
python scripts/awpy_extract.py game.dem --match-id UUID --output report.json

The admin reviews the JSON before importing it on the CS2 Intelligence site.
Demo files are copyrighted match recordings: only parse files you are allowed to use.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def bounded_nonnegative(value: object, max_value: float) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    value = float(value)
    return round(value, 3) if math.isfinite(value) and 0 <= value <= max_value else None


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract verified demo stats using Awpy.")
    parser.add_argument("demo", type=Path, help="Local CS2 Source 2 .dem recording")
    parser.add_argument("--match-id", required=True, help="CS2 Intelligence finished match UUID")
    parser.add_argument("--output", required=True, type=Path, help="Generated JSON file")
    args = parser.parse_args()
    if not args.demo.is_file() or args.demo.suffix.lower() != ".dem":
        parser.error("Select a real local .dem file, not a URL or JSON file.")
    if args.demo.stat().st_size > 2 * 1024**3:
        parser.error("Demo file is above the 2 GiB safety limit.")
    try:
        match_id = str(UUID(args.match_id))
    except ValueError:
        parser.error("--match-id must be a valid UUID from a finished match in the site.")
    try:
        from awpy import Demo
    except ImportError as error:
        raise SystemExit("Awpy is missing. Install it with: python -m pip install awpy") from error

    demo = Demo(args.demo)
    # Awpy >=3 uses lazy decoding; earlier 2.x required explicit .parse().
    if hasattr(demo, "load"):
        demo.load("kills", "damages", "rounds")
    elif hasattr(demo, "parse"):
        demo.parse()
    else:
        raise SystemExit("Unsupported Awpy version. Upgrade awpy.")

    header = demo.header
    map_name = str(header.get("map_name", "")).lower()
    if not re.fullmatch(r"de_[a-z0-9_]{2,40}", map_name):
        raise SystemExit("Demo has no verified CS2 competitive map name.")
    rounds = demo.rounds
    kills = demo.kills
    stats = getattr(demo, "stats", None)
    if stats is None:
        raise SystemExit("Awpy has no aggregated player stats. Update to the latest Awpy.")
    records = stats.to_dicts()
    players = []
    for record in records[:30]:
        name = record.get("name")
        if not isinstance(name, str) or not name or len(name) > 80:
            continue
        steam = str(record.get("steamid") or "")
        steam = steam if re.fullmatch(r"\d{16,18}", steam) else None
        row = {"name": name, "steamId": steam}
        for source, dest in (("kills", "kills"), ("deaths", "deaths"), ("assists", "assists")):
            value = bounded_nonnegative(record.get(source), 150)
            if value is None or not value.is_integer():
                raise SystemExit(f"Missing or invalid {source} in Awpy player stats")
            row[dest] = int(value)
        row["adr"] = bounded_nonnegative(record.get("adr"), 1000)
        row["kast"] = bounded_nonnegative(record.get("kast"), 100)
        players.append(row)
    if not players:
        raise SystemExit("No validated players in this demo.")
    payload = {
        "schemaVersion": 1,
        "matchId": match_id,
        "demoSha256": sha256(args.demo),
        "mapName": map_name,
        "rounds": int(rounds.height),
        "kills": int(kills.height),
        "extractedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "players": players,
    }
    if not 0 <= payload["rounds"] <= 100 or not 0 <= payload["kills"] <= 1000:
        raise SystemExit("Demo round/kill counts are outside validated bounds.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Awpy report created: {args.output} ({len(players)} players, {payload['rounds']} rounds)")
    print("No demo was uploaded. Import this JSON in the authenticated admin panel.")


if __name__ == "__main__":
    main()
