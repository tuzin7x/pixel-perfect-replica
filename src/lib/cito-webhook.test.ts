import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CITO_CATCHUP_WINDOW_MS, CITO_FRESH_WINDOW_MS, citoSignatureValid, deliveryAttempt, parseCitoWebhook } from "./cito-webhook";

// Vetor de teste publicado em https://citoapi.com/docs/webhooks/ ("Test your code offline"): exemplo da documentação.
const DOC_SECRET = "cito_test_secret_123";
const DOC_BODY = '{"event":"lol.live.state","id":"sample-event-id-123","timestamp":"2026-06-07T16:00:00.000Z","data":{"gameId":"lol-game-123","matchId":"lol-match-123","league":"LEC","gameTime":1337,"blueTeam":{"tag":"G2","kills":7,"gold":24800,"towers":3,"dragons":2,"barons":0},"redTeam":{"tag":"FNC","kills":5,"gold":23700,"towers":2,"dragons":1,"barons":0}}}';
const DOC_SIG = "97db77f5cd96e09a70dcf6cc75fc5d92d780c41ce82c853b51e4070954c54171";

describe("Cito signature (hex HMAC-SHA256 of the raw body)", () => {
  it("accepts the documented test vector", () => {
    expect(citoSignatureValid(DOC_BODY, DOC_SIG, DOC_SECRET)).toBe(true);
    expect(citoSignatureValid(DOC_BODY, DOC_SIG.toUpperCase(), DOC_SECRET)).toBe(true);
  });
  it("rejects one changed byte of the body or the signature, a wrong secret and bad shapes", () => {
    expect(citoSignatureValid(DOC_BODY + " ", DOC_SIG, DOC_SECRET)).toBe(false);
    expect(citoSignatureValid(DOC_BODY, DOC_SIG.slice(0, -1) + "0", DOC_SECRET)).toBe(false);
    expect(citoSignatureValid(DOC_BODY, DOC_SIG, DOC_SECRET + "x")).toBe(false);
    expect(citoSignatureValid(DOC_BODY, "sha256=" + DOC_SIG, DOC_SECRET)).toBe(false);
    expect(citoSignatureValid(DOC_BODY, DOC_SIG.slice(0, 10), DOC_SECRET)).toBe(false);
    expect(citoSignatureValid(DOC_BODY, null, DOC_SECRET)).toBe(false);
    expect(citoSignatureValid(DOC_BODY, DOC_SIG, "short")).toBe(false);
    expect(citoSignatureValid(DOC_BODY, DOC_SIG, undefined)).toBe(false);
  });
});

// Exemplo da documentação (https://citoapi.com/docs/api/cs2/webhooks/, cs2.match.completed), com timestamp ajustado ao relógio do teste.
const NOW = Date.parse("2026-11-08T15:24:05.000Z");
const completed = (over: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => ({
  event: "cs2.match.completed", id: "a1b2c3d4-0000-4000-8000-000000000000", timestamp: "2026-11-08T15:24:03.312Z",
  event_type: "cs2.match.completed", match_id: "cs2-match-2400316", previous_state: null,
  data: { event: "ESL Challenger League Season 52 Europe Cup 11", teams: ["Balkan Outlaws", "The Last Resort"], endsAt: "2026-11-08T15:24:03.241Z",
    league: "cs2", matchId: "cs2-match-2400316", team1Score: 2, team2Score: 0, winnerTeamId: "cs2-team-14130", ...data },
  ...over,
});

describe("Cito envelope", () => {
  it("parses the documented cs2.match.completed example", () => {
    const r = parseCitoWebhook(completed(), NOW);
    expect(r).toEqual({ ok: true, value: expect.objectContaining({ eventId: "a1b2c3d4-0000-4000-8000-000000000000", event: "cs2.match.completed",
      stored: true, isTest: false, citoMatchId: "cs2-match-2400316", team1Score: 2, team2Score: 0, winnerTeamId: "cs2-team-14130",
      endsAt: "2026-11-08T15:24:03.241Z" }) });
  });
  it("parses the documented cs2.map.started example and treats 'Default'/'TBA' as unknown map", () => {
    const body = { event: "cs2.map.started", id: "e-1", timestamp: "2026-11-08T15:24:00.000Z", match_id: "cs2-match-2400439",
      data: { mapId: "cs2-match-2400439-map-1", league: "cs2", mapName: "Default", matchId: "cs2-match-2400439", mapNumber: 1, team1Score: null, team2Score: null } };
    const r = parseCitoWebhook(body, NOW);
    expect(r.ok && r.value).toMatchObject({ citoMapId: "cs2-match-2400439-map-1", mapNumber: 1, mapName: null, team1Score: null });
    const named = parseCitoWebhook({ ...body, data: { ...body.data, mapName: "de_Ancient" } }, NOW);
    expect(named.ok && named.value.mapName).toBe("ancient");
  });
  it("rejects a replay of an old signed body (window on the SIGNED timestamp)", () => {
    expect(parseCitoWebhook(completed(), NOW + CITO_FRESH_WINDOW_MS + 4_000)).toEqual({ ok: false, reason: "stale" });
    expect(parseCitoWebhook(completed({ timestamp: new Date(NOW + 10 * 60_000).toISOString() }), NOW)).toEqual({ ok: false, reason: "future" });
  });
  it("accepts Cito catch-ups and replays (flagged inside the signed data) up to 7 days", () => {
    const late = NOW + 2 * 24 * 3600_000;
    expect(parseCitoWebhook(completed({}, { catch_up: true }), late).ok).toBe(true);
    expect(parseCitoWebhook(completed({}, { replayed: true, original_event_id: "x" }), late).ok).toBe(true);
    expect(parseCitoWebhook(completed({}, { catch_up: true }), NOW + CITO_CATCHUP_WINDOW_MS + 4_000).ok).toBe(false);
  });
  it("marks test deliveries and does not store live ticks", () => {
    const t = parseCitoWebhook(completed({ test: true }), NOW);
    expect(t.ok && t.value.isTest).toBe(true);
    const tick = parseCitoWebhook({ ...completed(), event: "cs2.round.ended" }, NOW);
    expect(tick.ok && tick.value.stored).toBe(false);
  });
  it("rejects malformed envelopes", () => {
    expect(parseCitoWebhook([], NOW)).toEqual({ ok: false, reason: "invalid_shape" });
    expect(parseCitoWebhook(completed({ id: "bad id!" }), NOW)).toEqual({ ok: false, reason: "invalid_id" });
    expect(parseCitoWebhook(completed({ event: "DROP TABLE", event_type: undefined }), NOW)).toEqual({ ok: false, reason: "invalid_event" });
    expect(parseCitoWebhook(completed({ timestamp: "ontem" }), NOW)).toEqual({ ok: false, reason: "invalid_timestamp" });
    const evil = parseCitoWebhook(completed({ match_id: "cs2-match-1; drop" }, { matchId: "x" }), NOW);
    expect(evil.ok && evil.value.citoMatchId).toBeNull();
  });
  it("reads the delivery attempt header", () => {
    expect(deliveryAttempt("2")).toBe(2);
    expect(deliveryAttempt("x")).toBeNull();
    expect(deliveryAttempt(null)).toBeNull();
  });
});

// ------------------------------------------------------------------ route

const mocks = vi.hoisted(() => ({ record: vi.fn(), process: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => options }));
vi.mock("@/lib/cito-webhook.server", () => ({ recordCitoWebhook: mocks.record, processCitoWebhook: mocks.process }));
import { Route as citoRoute } from "@/routes/api/public/webhooks/cito";

type Handler = (args: { request: Request }) => Promise<Response>;
const post = (citoRoute as unknown as { server: { handlers: { POST: Handler } } }).server.handlers.POST;
const SECRET = "whsec-test-secret-0123456789abcdef";
const sign = (raw: string, secret = SECRET) => createHmac("sha256", secret).update(raw).digest("hex");
const req = (raw: string, headers: Record<string, string> = {}) =>
  new Request("https://app.invalid/api/public/webhooks/cito", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: raw });

describe("Cito webhook route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    vi.stubEnv("CITO_PRO_ENABLED", "true");
    vi.stubEnv("CITO_WEBHOOK_SECRET", SECRET);
    mocks.record.mockResolvedValue({ status: "recorded", rowId: 7 });
    mocks.process.mockResolvedValue("linked");
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

  it("does nothing while CITO_PRO_ENABLED is off", async () => {
    vi.stubEnv("CITO_PRO_ENABLED", "");
    const raw = JSON.stringify(completed());
    const r = await post({ request: req(raw, { "x-cito-signature": sign(raw) }) });
    expect(r.status).toBe(503);
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("is 503 without a configured secret", async () => {
    vi.stubEnv("CITO_WEBHOOK_SECRET", "");
    const raw = JSON.stringify(completed());
    expect((await post({ request: req(raw, { "x-cito-signature": sign(raw) }) })).status).toBe(503);
  });
  it("accepts a valid signature, stores once and processes after the 202", async () => {
    const raw = JSON.stringify(completed());
    const r = await post({ request: req(raw, { "x-cito-signature": sign(raw), "x-cito-delivery-attempt": "1" }) });
    expect(r.status).toBe(202);
    expect(mocks.record).toHaveBeenCalledWith(expect.objectContaining({ eventId: "a1b2c3d4-0000-4000-8000-000000000000" }), 1);
    expect(mocks.process).toHaveBeenCalledWith(7, expect.objectContaining({ event: "cs2.match.completed" }));
  });
  it("rejects an invalid signature without storing, and unsigned traffic without reading the body", async () => {
    const raw = JSON.stringify(completed());
    expect((await post({ request: req(raw, { "x-cito-signature": sign(raw, SECRET + "x") }) })).status).toBe(401);
    expect((await post({ request: req(raw + " ", { "x-cito-signature": sign(raw) }) })).status).toBe(401);
    const unsigned = req(raw);
    expect((await post({ request: unsigned })).status).toBe(401);
    expect(unsigned.bodyUsed).toBe(false);
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("answers a retry of the same event id as duplicate (200, no second processing)", async () => {
    mocks.record.mockResolvedValueOnce({ status: "recorded", rowId: 7 }).mockResolvedValueOnce({ status: "duplicate" });
    const raw = JSON.stringify(completed());
    expect((await post({ request: req(raw, { "x-cito-signature": sign(raw) }) })).status).toBe(202);
    const again = await post({ request: req(raw, { "x-cito-signature": sign(raw), "x-cito-delivery-attempt": "2" }) });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ status: "duplicate" });
    expect(mocks.process).toHaveBeenCalledTimes(1);
  });
  it("refuses a correctly signed but old body (replay) without storing", async () => {
    vi.setSystemTime(NOW + 60 * 60_000);
    const raw = JSON.stringify(completed());
    const r = await post({ request: req(raw, { "x-cito-signature": sign(raw) }) });
    expect(r.status).toBe(400);
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("acknowledges signed live ticks without storing them", async () => {
    const raw = JSON.stringify({ ...completed(), event: "cs2.score.updated" });
    const r = await post({ request: req(raw, { "x-cito-signature": sign(raw) }) });
    expect(r.status).toBe(200);
    expect(mocks.record).not.toHaveBeenCalled();
  });
  // Re-audit F12: the old single limiter (600/min) ran before the signature check, so 650 forged requests
  // left the real delivery with a 429. Now the forger is refused on its own budget and Cito goes through.
  it("forged signatures from one client never block a valid delivery from another (re-audit F12)", async () => {
    const raw = JSON.stringify(completed());
    const codes = new Map<number, number>();
    let refusedUnread = 0;
    for (let i = 0; i < 650; i++) {
      const forged = req(raw, { "x-cito-signature": sign(raw, SECRET + "x"), "cf-connecting-ip": "6.6.6.6" });
      const r = await post({ request: forged });
      codes.set(r.status, (codes.get(r.status) ?? 0) + 1);
      if (r.status === 429 && !forged.bodyUsed) refusedUnread++;
    }
    expect(codes.get(401)).toBe(30);
    expect(codes.get(429)).toBe(620);
    expect(refusedUnread).toBe(620); // refused before reading the body
    const r = await post({ request: req(raw, { "x-cito-signature": sign(raw), "cf-connecting-ip": "34.1.2.3" }) });
    expect(r.status).toBe(202);
    expect(mocks.record).toHaveBeenCalledTimes(1);
  });
  it("asks Cito to retry (503) when the receipt cannot be stored", async () => {
    mocks.record.mockRejectedValueOnce(new Error("store_failed"));
    const raw = JSON.stringify(completed());
    expect((await post({ request: req(raw, { "x-cito-signature": sign(raw) }) })).status).toBe(503);
  });
});
