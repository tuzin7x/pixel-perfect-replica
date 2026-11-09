/** Readable cause of a failure for job logs. Database errors from supabase-js are plain objects
 * (code, message), not `Error`s, and used to be logged as a bare "falha" (data review and
 * Auditor v1, 2026-11-09): keep the code and the message. */
export function errorText(e: unknown, max = 160): string {
  if (e instanceof Error) return e.message.slice(0, max);
  if (e && typeof e === "object") {
    const o = e as Record<string, unknown>;
    const code = typeof o["code"] === "string" ? o["code"] : null;
    const msg = typeof o["message"] === "string" ? o["message"] : typeof o["details"] === "string" ? o["details"] : null;
    if (code || msg) return [code, msg].filter(Boolean).join(" ").slice(0, max);
  }
  return typeof e === "string" && e ? e.slice(0, max) : "falha sem detalhe";
}
