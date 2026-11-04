/** Select the Google sign-in backend without silently falling back to Lovable.
 * External Supabase projects must explicitly configure Google OAuth.
 */
export type GoogleAuthFlow = "lovable" | "native" | "hidden";

export function googleAuthFlow(backend: string | undefined, googleEnabled: string | undefined): GoogleAuthFlow {
  if (backend !== "external-supabase") return "lovable";
  return googleEnabled === "true" ? "native" : "hidden";
}
