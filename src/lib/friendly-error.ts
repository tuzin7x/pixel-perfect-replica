/**
 * Turns a technical error into short pt-BR text for the user (designer v1). Internal messages
 * ("Invariant failed", "Failed to fetch", HTTP codes, English stack text) never reach the screen:
 * the user sees what happened and that nothing was replaced by an estimate.
 */
export function friendlyErrorMessage(error: unknown): string {
  // Database errors from supabase-js are plain objects ({ code, message }), not `Error`s.
  const obj = error && typeof error === "object" && !(error instanceof Error) ? (error as Record<string, unknown>) : null;
  const fromObj = obj
    ? [obj["code"], obj["message"]].filter((v): v is string => typeof v === "string" && v.length > 0).join(" ")
    : "";
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : fromObj;
  const m = raw.trim();
  if (!m) return "Erro desconhecido.";
  if (/invariant failed|unexpected token|is not valid json|json\.parse|serializ|seroval/i.test(m))
    return "O servidor respondeu de um jeito inesperado.";
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed|err_network|err_internet/i.test(m))
    return "Sem conexão com o servidor.";
  if (/abort|timeout|timed out|tempo esgotado|statement timeout|57014/i.test(m))
    return "O servidor demorou demais para responder.";
  if (/unauthori[sz]ed|jwt|not authenticated|401|sess[aã]o/i.test(m))
    return "Sua sessão expirou. Entre de novo.";
  if (/forbidden|permission denied|403|42501/i.test(m))
    return "Você não tem acesso a estes dados.";
  if (/\b5\d\d\b|internal server error|bad gateway|service unavailable/i.test(m))
    return "O servidor está com problema agora.";
  // Already written for people (pt-BR, no stack, short): show it as is.
  if (m.length <= 160 && /[áâãàçéêíóôõú]|\b(não|sem|indispon|tente|falh|erro)\b/i.test(m) && !/\bat\s+\S+\s*\(/.test(m))
    return m;
  return "Erro inesperado.";
}
