/**
 * Browser vault (dona 2026-11-23, opção B): the user's wallet key is encrypted IN THE BROWSER with a password only the
 * user knows (PBKDF2-SHA256, 600 000 iterations -> AES-256-GCM). The server stores only the ciphertext and can never
 * open it. Decrypted keys live only in the tab's memory. WebCrypto only; no dependency.
 */
export const VAULT_ITERATIONS = 600_000;
export const MIN_PASSWORD = 10;

export interface SealedVault { ciphertext: string; iv: string; salt: string; iterations: number }

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Normalizes and validates a private key (64 hex chars, optional 0x). Throws on anything else. */
export function normalizePrivateKey(raw: string): `0x${string}` {
  const k = raw.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(k)) throw new Error("Chave inválida: devem ser 64 caracteres hexadecimais.");
  return `0x${k}`;
}

export function passwordProblem(p: string): string | null {
  if (p.length < MIN_PASSWORD) return `Use pelo menos ${MIN_PASSWORD} caracteres.`;
  if (!/[a-zA-Z]/.test(p) || !/[0-9]/.test(p)) return "Misture letras e números.";
  return null;
}

export async function sealKey(privateKey: string, password: string, iterations = VAULT_ITERATIONS): Promise<SealedVault> {
  const pk = normalizePrivateKey(privateKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, new TextEncoder().encode(pk)));
  return { ciphertext: b64(ct), iv: b64(iv), salt: b64(salt), iterations };
}

/** Opens the vault; a wrong password fails the AES-GCM tag check and throws a friendly error. */
export async function openKey(v: SealedVault, password: string): Promise<`0x${string}`> {
  const key = await deriveKey(password, unb64(v.salt), v.iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(v.iv) as BufferSource }, key, unb64(v.ciphertext) as BufferSource);
    return normalizePrivateKey(new TextDecoder().decode(pt));
  } catch {
    throw new Error("Senha incorreta.");
  }
}
