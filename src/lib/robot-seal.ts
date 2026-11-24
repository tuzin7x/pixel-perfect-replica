/**
 * Seals a Polymarket key for the Stockholm robot in the user's own browser (owner 2026-11-24): RSA-OAEP 3072 with
 * SHA-256 and the robot's public key (SPKI, base64). Only the robot's private key, which never leaves the server,
 * opens it; the site and the database only ever hold the sealed box.
 */
export interface SealPayload { privateKey: string; funder: string; signatureType: number }

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const bytesToB64 = (bytes: Uint8Array) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };

export function normalizeKey(raw: string): string | null {
  const k = raw.trim();
  const hex = k.startsWith("0x") ? k.slice(2) : k;
  return /^[0-9a-fA-F]{64}$/.test(hex) ? "0x" + hex.toLowerCase() : null;
}

export async function sealForRobot(spkiB64: string, p: SealPayload): Promise<string> {
  const key = await crypto.subtle.importKey("spki", b64ToBytes(spkiB64), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const body = new TextEncoder().encode(JSON.stringify({ k: p.privateKey, f: p.funder.toLowerCase(), s: p.signatureType }));
  return bytesToB64(new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, body)));
}
