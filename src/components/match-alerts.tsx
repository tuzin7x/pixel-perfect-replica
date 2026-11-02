import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { currentUserQuery, matchesQuery } from "@/lib/queries";
import { readMatchPreferences } from "@/lib/use-favorites";

/** Browser notifications are opt-in and only work while the website is open. */
export function MatchAlerts() {
  const { data: me } = useQuery(currentUserQuery);
  const { data: matches } = useQuery(matchesQuery);
  const preferences = readMatchPreferences(me?.profile?.preferences);
  const favoritesKey = preferences.favoriteMatchIds.join(",") + "|" + preferences.favoriteTeamIds.join(",");

  useEffect(() => {
    if (!preferences.alertBeforeMatch || !favoritesKey || !matches?.length) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const check = () => {
      const now = Date.now();
      for (const match of matches) {
        const watched = preferences.favoriteMatchIds.includes(match.id) ||
          (match.team1_id !== null && preferences.favoriteTeamIds.includes(match.team1_id)) ||
          (match.team2_id !== null && preferences.favoriteTeamIds.includes(match.team2_id));
        if (!watched || match.status !== "upcoming" || !match.scheduled_at) continue;
        const delta = new Date(match.scheduled_at).getTime() - now;
        if (delta <= 0 || delta > 10 * 60_000) continue;
        const key = "cs2-alerted-" + match.id + "-" + match.scheduled_at;
        try {
          if (sessionStorage.getItem(key)) continue;
          sessionStorage.setItem(key, "1");
          const title = (match.team1?.name || "Equipe 1") + " vs " + (match.team2?.name || "Equipe 2");
          new Notification("CS2 Intelligence: partida em breve", {
            body: title + " · começa em até 10 minutos.",
            tag: key,
          });
        } catch {
          // Notifications can be blocked by the browser or OS.
        }
      }
    };
    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, [preferences.alertBeforeMatch, favoritesKey, matches]);
  return null;
}
