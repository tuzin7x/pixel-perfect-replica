import { describe, expect, it } from "vitest";
import { SUPABASE_MIGRATION_TARGET, validateSupabaseCutoverEnv } from "./supabase-cutover-env";

const good = () => ({
  VITE_AUTH_BACKEND: "external-supabase",
  VITE_SUPABASE_URL: `https://${SUPABASE_MIGRATION_TARGET}.supabase.co`,
  SUPABASE_URL: `https://${SUPABASE_MIGRATION_TARGET}.supabase.co`,
  VITE_SUPABASE_PROJECT_ID: SUPABASE_MIGRATION_TARGET,
  SUPABASE_PROJECT_ID: SUPABASE_MIGRATION_TARGET,
  VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_stub_only",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_stub_only",
});

describe("external Supabase migration environment guard", () => {
  it("does not interfere with Lovable Cloud's current production mode", () => {
    expect(() => validateSupabaseCutoverEnv({})).not.toThrow();
    expect(() => validateSupabaseCutoverEnv({ VITE_AUTH_BACKEND: "lovable-cloud" })).not.toThrow();
  });
  it("rejects an accidental migration without the external auth flag", () => {
    expect(() => validateSupabaseCutoverEnv({
      VITE_SUPABASE_URL: good().VITE_SUPABASE_URL,
      VITE_AUTH_BACKEND: "lovable-cloud",
    })).toThrow("VITE_AUTH_BACKEND");
    expect(() => validateSupabaseCutoverEnv({
      SUPABASE_PROJECT_ID: SUPABASE_MIGRATION_TARGET,
    })).toThrow("VITE_AUTH_BACKEND");
  });
  it("accepts a consistently configured external project", () => {
    expect(() => validateSupabaseCutoverEnv(good())).not.toThrow();
    expect(() => validateSupabaseCutoverEnv({
      ...good(),
      VITE_SUPABASE_URL: good().VITE_SUPABASE_URL + "/",
    })).not.toThrow();
  });
  it("rejects missing client or server configuration", () => {
    expect(() => validateSupabaseCutoverEnv({ VITE_AUTH_BACKEND: "external-supabase" })).toThrow("VITE_SUPABASE_URL");
    expect(() => validateSupabaseCutoverEnv({ ...good(), SUPABASE_PUBLISHABLE_KEY: undefined })).toThrow("SUPABASE_PUBLISHABLE_KEY");
  });
  it("rejects a split-brain connection to Lovable's old project", () => {
    expect(() => validateSupabaseCutoverEnv({
      ...good(), SUPABASE_URL: "https://legacy.supabase.co",
    })).toThrow("SUPABASE_URL");
    expect(() => validateSupabaseCutoverEnv({
      ...good(), SUPABASE_PROJECT_ID: "legacy",
    })).toThrow("SUPABASE_PROJECT_ID");
  });
  it("rejects mismatched or privileged browser keys", () => {
    expect(() => validateSupabaseCutoverEnv({
      ...good(), SUPABASE_PUBLISHABLE_KEY: "sb_publishable_other",
    })).toThrow("divergentes");
    expect(() => validateSupabaseCutoverEnv({
      ...good(), VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_bad",
    })).toThrow("divergentes");
    expect(() => validateSupabaseCutoverEnv({
      ...good(), VITE_SUPABASE_SERVICE_ROLE_KEY: "never_in_browser",
    })).toThrow("não pode ser exposta");
  });
});
