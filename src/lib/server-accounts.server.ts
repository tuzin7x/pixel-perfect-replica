/**
 * More accounts on the ONE Stockholm robot (owner 2026-11-24: "um robô já basta", option 2; the friends agreed the
 * keys live on the owner's server, where she has root). Each user pastes the key ONCE on the site: the browser seals
 * it with the robot's public key (RSA-OAEP 3072) and the site keeps only that sealed box (server_account_keys,
 * migration 0200), which only the robot can open. The robot reports each account (wallet, key ok, balance) in its
 * heartbeat and sends that user's manual bets with that user's key. Copies (copytrade) stay on the principal account.
 */
type Db = any;
export interface ServerAccount { userId: string; name: string | null; keyOk: boolean; signer: string | null; funder: string | null; balanceUsd: number | null }
const prefsKey = (userId: string) => `server-account-prefs-v1:${userId}`;

/** This user's account on the robot (principal = the real-account holder), with the robot's shared state. */
export async function serverAccountFor(db: Db, userId: string) {
  const { readExecHeartbeat, execAlive } = await import("./exec-bridge.server");
  const { holdsRealAccount } = await import("./real-account");
  const hb = await readExecHeartbeat(db);
  const alive = execAlive(hb);
  const principal = holdsRealAccount(userId);
  const list: ServerAccount[] = Array.isArray((hb as any)?.accounts) ? (hb as any).accounts : [];
  const acct: ServerAccount | null = principal
    ? (hb ? { userId, name: null, keyOk: !!hb.keyOk, signer: hb.signer, funder: hb.funder, balanceUsd: hb.balanceUsd } : null)
    : list.find((a) => a && a.userId === userId) ?? null;
  return { hb, alive, principal, acct, geo: alive && hb ? hb.geo : { blocked: null, country: null, region: null }, mode: hb?.mode ?? null };
}

/** The "Apostas reais (manual)" switch of a non-principal account (the principal uses the site flag). */
export async function readManualSwitch(db: Db, userId: string): Promise<boolean> {
  const { data } = await db.from("shared_cache").select("payload").eq("key", prefsKey(userId)).maybeSingle();
  return data?.payload?.realManual === true;
}
export async function setManualSwitch(db: Db, userId: string, on: boolean, now = Date.now()) {
  await db.from("shared_cache").upsert({ key: prefsKey(userId), payload: { realManual: on }, computed_at: new Date(now).toISOString() }, { onConflict: "key" });
  await db.from("operations_audit_log").insert({ user_id: userId, action: "flag_changed", details: { key: "server_manual", enabled: on } });
  return { realManual: on };
}

/** Robot public key the browser seals with (null while the robot is off or too old to publish one). */
export async function robotKey(db: Db) {
  const { readExecHeartbeat, execAlive } = await import("./exec-bridge.server");
  const hb: any = await readExecHeartbeat(db);
  return execAlive(hb) && hb?.robotKey ? hb.robotKey as { id: string; spki: string } : null;
}

export async function myStoredKey(db: Db, userId: string) {
  const { data } = await db.from("server_account_keys").select("funder,signature_type,robot_key_id,updated_at").eq("user_id", userId).maybeSingle();
  return data ? { funder: String(data.funder), signatureType: Number(data.signature_type), robotKeyId: String(data.robot_key_id), updatedAt: String(data.updated_at) } : null;
}

export async function saveSealedKey(db: Db, userId: string, v: { sealed: string; keyId: string; funder: string; signatureType: number }, now = Date.now()) {
  const rk = await robotKey(db);
  if (!rk || rk.id !== v.keyId) throw new Error("O servidor de Estocolmo mudou ou está desligado; recarregue a página e tente de novo.");
  const { error } = await db.from("server_account_keys").upsert({
    user_id: userId, sealed: v.sealed, robot_key_id: v.keyId, funder: v.funder.toLowerCase(), signature_type: v.signatureType,
    fetched_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw new Error("Não foi possível guardar: " + error.message);
  await db.from("operations_audit_log").insert({ user_id: userId, action: "settings_saved", details: { kind: "server_account_key", funder: v.funder.toLowerCase() } });
  return { ok: true };
}

export async function removeSealedKey(db: Db, userId: string) {
  await db.from("server_account_keys").delete().eq("user_id", userId);
  await setManualSwitch(db, userId, false);
  return { ok: true };
}
