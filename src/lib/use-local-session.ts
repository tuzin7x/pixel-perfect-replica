import { useEffect, useState } from "react";

/** True when this browser holds a Supabase session (CTA only; every page and
 * server call still verifies the token). Read after mount: SSR shows the
 * signed-out CTAs, and no Supabase code is loaded on the landing. */
export function useHasLocalSession(): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) ?? "";
        if (/^sb-.+-auth-token$/.test(k) && (localStorage.getItem(k) ?? "").includes("access_token")) { setHas(true); return; }
      }
    } catch { /* storage blocked: keep the signed-out CTAs */ }
  }, []);
  return has;
}
