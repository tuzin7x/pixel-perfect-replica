/**
 * Build-time cutover invariant for the 7x Intelligence staging/production bundle.
 * Does not read or log actual key values and deliberately leaves Lovable mode unchanged.
 */
export const SUPABASE_MIGRATION_TARGET = "pokureiuqwtemdynrqsw";

type Env = Record<string, string | undefined>;

export function validateSupabaseCutoverEnv(env: Env): void {
  const mentionsNewProject = [
    "VITE_SUPABASE_URL",
    "SUPABASE_URL",
    "VITE_SUPABASE_PROJECT_ID",
    "SUPABASE_PROJECT_ID",
  ].some((name) => env[name]?.includes(SUPABASE_MIGRATION_TARGET));

  // A key-only or URL-only switch is unsafe even if the migration flag was forgotten.
  if (env["VITE_AUTH_BACKEND"] !== "external-supabase") {
    if (mentionsNewProject) {
      throw new Error("Supabase externo: configure VITE_AUTH_BACKEND=external-supabase antes de trocar qualquer projeto.");
    }
    return;
  }

  const required = [
    "VITE_SUPABASE_URL",
    "SUPABASE_URL",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_PUBLISHABLE_KEY",
    "VITE_SUPABASE_PROJECT_ID",
    "SUPABASE_PROJECT_ID",
  ] as const;

  for (const name of required) {
    if (!env[name]?.trim()) throw new Error(`Supabase externo: configuração ausente: ${name}.`);
  }

  const expectedUrl = `https://${SUPABASE_MIGRATION_TARGET}.supabase.co`;
  for (const name of ["VITE_SUPABASE_URL", "SUPABASE_URL"] as const) {
    const value = env[name]!.trim().replace(/[/]+$/, "");
    if (value !== expectedUrl) {
      throw new Error(`Supabase externo: ${name} não aponta para o projeto de homologação aprovado.`);
    }
  }

  for (const name of ["VITE_SUPABASE_PROJECT_ID", "SUPABASE_PROJECT_ID"] as const) {
    if (env[name] !== SUPABASE_MIGRATION_TARGET) {
      throw new Error(`Supabase externo: ${name} não corresponde ao projeto aprovado.`);
    }
  }

  const clientKey = env["VITE_SUPABASE_PUBLISHABLE_KEY"]!;
  const serverKey = env["SUPABASE_PUBLISHABLE_KEY"]!;
  if (!clientKey.startsWith("sb_publishable_") || clientKey !== serverKey) {
    throw new Error("Supabase externo: chaves publicáveis do frontend e do servidor divergentes ou inválidas.");
  }

  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith("VITE_") && /SECRET|SERVICE_ROLE|PRIVATE_KEY|JWT_SECRET/i.test(name) && value) {
      throw new Error(`Supabase externo: variável privilegiada não pode ser exposta ao navegador: ${name}.`);
    }
  }

  if (env["SUPABASE_SERVICE_ROLE_KEY"] === clientKey) {
    throw new Error("Supabase externo: chave do servidor não pode ser a chave publicável.");
  }
}
