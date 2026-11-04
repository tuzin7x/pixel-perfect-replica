# 7x Python challenger lab (offline, not deployed)

This is the first controlled ML experiment alongside the existing Elo engine.
It does **not** fetch credentials, alter Supabase, write predictions, or promote a model.

## Input data contract

Provide a CSV with:
`match_id,scheduled_at,team1_id,team2_id,team1_win,elo_prob,elo_diff,form_diff,team1_games,team2_games`.

- **All feature values and Elo probabilities must be calculated as-of at least 24 hours before the scheduled match**, using only information already known at that time. The trainer cannot prove provenance from a CSV; an exporter with point-in-time checks is required before trusting results.
- `team1_win` is the **final label only**, never a feature.
- Use unique completed matches, ISO 8601 timestamps with UTC offsets, and both outcome classes.
- `elo_prob` must be a historical pregame baseline, not recomputed using later results.
- Never include betting odds, future match statistics, live telemetry, or current roster information retroactively.
- Rows are sorted by kickoff time; training, validation and final test are chronological with 24-hour split purges.
- Model selection uses validation only. Final test is evaluated once; its comparison with Elo is a research gate, not automatic deployment.

## Run locally

```bash
python -m venv .venv
. .venv/bin/activate
pip install -r scripts/python_challenger/requirements.txt
python scripts/python_challenger/train.py --input /path/to/verified_asof_matches.csv --output artifacts/challenger-report.json
python -m unittest discover -s scripts/python_challenger -p 'test_*.py'
```

## Next integration gate

Build a verified point-in-time exporter from the existing Supabase historical fixture/roster tables. Audit embargo, missingness, duplicate fixtures, and data availability timestamps. Add player/roster/map features only when their pregame provenance is provable. Compare multiple time periods and tournament cohorts. Only then evaluate a read-only shadow scorer in the web app. **Do not use this report as an official pick signal.**
