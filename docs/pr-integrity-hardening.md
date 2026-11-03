# Preserve pick identity and report incomplete syncs

An unannounced postponement cleared the fixture kickoff and permanently voided
the recorded pick. Settlement also checked only the selected team, allowing an
A-vs-B pick to be scored after the opponent changed to C. Preserve pending picks
through unknown postponements and require both original team identities, using
the immutable forecast snapshot for bot picks.

Share format-consistent score validation across settlement, Elo training,
verified history, catalog matching and live-board completion. Traverse pending
ledgers with timestamp/ID cursors so unresolved older rows cannot hide eligible
later ones when the pending set shrinks during updates.

Bound public webhook bodies by streamed UTF-8 bytes, preserve original HMAC
input, and authenticate FACEIT before charging its delivery allowance. Surface
downstream sync failures as `partial` in both the audit log and HTTP JSON; the
scheduled workflow validates the JSON status instead of accepting HTTP 200 alone.
The latest main was merged without rewriting history; partial reporting lives
in the new shared `runScheduledSync`, preserving both the managed Lovable
schedule (including `waitUntil`) and the GitHub OIDC backup route.

Validation details and exact final results are recorded in
[the continuity report](autonomous-continuity-2026-11-03.md). Regression coverage
includes changed opponents, unknown postponements, invalid series scores,
timestamp ties and shrinking pending sets, signed multibyte webhook bodies,
unauthenticated limiter exhaustion and the actual workflow shell with fake curl.

No schema migration, historical rewrite, model promotion or production execution.
Authenticated product flows and remote Actions still require access and review.
See [Lovable handoff](lovable-handoff-integrity-2026-11-03.md) for integration,
product checks and rollback instructions.
