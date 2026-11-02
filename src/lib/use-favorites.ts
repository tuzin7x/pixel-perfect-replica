import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { currentUserQuery } from "@/lib/queries";

export type MatchPreferences = {
  favoriteMatchIds: string[];
  favoriteTeamIds: string[];
  alertBeforeMatch: boolean;
};

export function readMatchPreferences(value: unknown): MatchPreferences {
  const prefs = value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const favoriteMatchIds = Array.isArray(prefs.favoriteMatchIds)
    ? [...new Set(prefs.favoriteMatchIds.filter((v): v is string =>
      typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)))].slice(0, 100)
    : [];
  const favoriteTeamIds = Array.isArray(prefs.favoriteTeamIds)
    ? [...new Set(prefs.favoriteTeamIds.filter((v): v is string =>
      typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)))].slice(0, 100)
    : [];
  return { favoriteMatchIds, favoriteTeamIds, alertBeforeMatch: prefs.alertBeforeMatch === true };
}

export function useMatchFavorites() {
  const qc = useQueryClient();
  const { data: me } = useQuery(currentUserQuery);
  const settings = readMatchPreferences(me?.profile?.preferences);
  const change = useMutation({
    mutationFn: async (next: MatchPreferences) => {
      if (!me?.id) throw new Error("Faça login para salvar favoritos.");
      const original = me.profile?.preferences;
      const base = original && typeof original === "object" && !Array.isArray(original)
        ? original as Record<string, unknown> : {};
      const { error } = await supabase.from("profiles").update({
        preferences: { ...base, favoriteMatchIds: next.favoriteMatchIds, favoriteTeamIds: next.favoriteTeamIds, alertBeforeMatch: next.alertBeforeMatch },
      }).eq("id", me.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
    onError: (error: Error) => toast.error(error.message),
  });
  return {
    settings,
    isPending: change.isPending,
    toggleMatch: (id: string) => {
      const next = settings.favoriteMatchIds.includes(id)
        ? settings.favoriteMatchIds.filter((v) => v !== id)
        : [...settings.favoriteMatchIds, id].slice(-100);
      change.mutate({ ...settings, favoriteMatchIds: next });
    },
    toggleTeam: (id: string) => {
      const next = settings.favoriteTeamIds.includes(id)
        ? settings.favoriteTeamIds.filter((v) => v !== id)
        : [...settings.favoriteTeamIds, id].slice(-100);
      change.mutate({ ...settings, favoriteTeamIds: next });
    },
    changeAlerts: (value: boolean) => change.mutate({ ...settings, alertBeforeMatch: value }),
  };
}
