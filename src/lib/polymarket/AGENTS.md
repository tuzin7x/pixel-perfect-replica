# Polymarket rules
- Polymarket quote freshness is observation time (`capturedAt`, re-confirmed by a live WS feed), never the CLOB book `timestamp`; linking fails closed via `linkFixturesToMarkets` and display states come from `polymarket/odds-board.ts`. Why: quiet books were hidden as stale.
