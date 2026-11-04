import { describe, expect, it } from "vitest";
import { googleAuthFlow } from "./auth-provider-mode";

describe("Google OAuth backend during Supabase migration", () => {
  it("preserves Lovable's current Google login by default", () => {
    expect(googleAuthFlow(undefined, undefined)).toBe("lovable");
    expect(googleAuthFlow("lovable-cloud", "true")).toBe("lovable");
  });

  it("hides Google login on external Supabase until the provider is configured", () => {
    expect(googleAuthFlow("external-supabase", undefined)).toBe("hidden");
    expect(googleAuthFlow("external-supabase", "false")).toBe("hidden");
  });

  it("uses native Supabase OAuth only after explicit opt-in", () => {
    expect(googleAuthFlow("external-supabase", "true")).toBe("native");
    expect(googleAuthFlow("external-supabase", "TRUE")).toBe("hidden");
  });
});
