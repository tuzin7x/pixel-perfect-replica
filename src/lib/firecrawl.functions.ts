import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Busca manual restrita ao administrador: nunca expõe a chave de API ao navegador. */
export const searchCS2WebSources = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { query: string }) => {
    const query = typeof input?.query === "string" ? input.query.trim() : "";
    if (query.length < 3 || query.length > 120) {
      throw new Error("Digite uma pesquisa de 3 a 120 caracteres.");
    }
    return { query };
  })
  .handler(async ({ data, context }) => {
    const { data: isAdmin, error } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (error || !isAdmin) throw new Error("Acesso restrito a administradores.");
    const { searchFirecrawl } = await import("@/lib/providers/firecrawl.server");
    return searchFirecrawl(data.query);
  });
