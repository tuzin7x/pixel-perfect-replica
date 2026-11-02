/**
 * Only official YouTube, Twitch and Kick embed origins.
 * Never place a provider-supplied arbitrary URL directly in an iframe.
 */
export type SupportedStream = {
  platform: "YouTube" | "Twitch" | "Kick";
  watchUrl: string;
  embedUrl: string | null;
};

/** Build the Twitch parent list from the actual browser frame chain. */
export function getTwitchParentDomains(
  currentHost: string,
  ancestorOrigins: readonly string[] = [],
  embeddedReferrer: string | null = null,
): string[] {
  const hosts = [currentHost.toLowerCase()];
  for (const origin of [...ancestorOrigins, ...(embeddedReferrer ? [embeddedReferrer] : [])]) {
    try {
      const url = new URL(origin);
      if (url.protocol === "https:") hosts.push(url.hostname.toLowerCase());
    } catch {
      // Browsers may omit referrers or provide an opaque ancestor origin.
    }
  }
  return [...new Set(hosts.filter((host) =>
    /^(?=.{1,253}$)[a-z0-9.-]+$/.test(host) && !host.startsWith(".") && !host.endsWith(".")
  ))];
}

export function parseOfficialStream(input: string, parentHostnames?: string | string[]): SupportedStream | null {
  const value = input.trim();
  if (!value || value.length > 2048) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;

  const hostname = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  const first = parts[0] || "";
  const safeId = (id: string) => /^[a-zA-Z0-9_-]{6,20}$/.test(id);
  const safeChannel = (name: string) => /^[a-zA-Z0-9_-]{2,35}$/.test(name);

  if (hostname === "youtube.com" || hostname === "www.youtube.com" ||
      hostname === "m.youtube.com" || hostname === "youtu.be") {
    const videoId = hostname === "youtu.be" ? first
      : first === "watch" ? url.searchParams.get("v") || ""
      : first === "live" || first === "embed" || first === "shorts" ? parts[1] || "" : "";
    if (!safeId(videoId)) return null;
    return {
      platform: "YouTube",
      watchUrl: "https://www.youtube.com/watch?v=" + videoId,
      embedUrl: "https://www.youtube-nocookie.com/embed/" + videoId + "?autoplay=0",
    };
  }

  if (hostname === "twitch.tv" || hostname === "www.twitch.tv" ||
      hostname === "m.twitch.tv") {
    if (!safeChannel(first)) return null;
    const videoId = first === "videos" ? parts[1] || "" : null;
    if (videoId !== null && !/^\d{6,20}$/.test(videoId)) return null;
    // Twitch validates ALL ancestor frame domains, not only the app's hostname.
    // Hostnames are supplied by the browser, never by an untrusted stream URL.
    const parents = (Array.isArray(parentHostnames)
      ? parentHostnames : parentHostnames ? [parentHostnames] : [])
      .map((host) => host.toLowerCase().trim())
      .filter((host) => /^(?=.{1,253}$)[a-z0-9.-]+$/.test(host))
      .filter((host, index, values) => values.indexOf(host) === index);
    const watchUrl = videoId ? "https://www.twitch.tv/videos/" + videoId
      : "https://www.twitch.tv/" + first;
    const params = videoId ? "video=v" + videoId : "channel=" + encodeURIComponent(first);
    return {
      platform: "Twitch",
      watchUrl,
      embedUrl: parents.length
        ? "https://player.twitch.tv/?" + params +
          parents.map((host) => "&parent=" + encodeURIComponent(host)).join("") +
          "&autoplay=false" : null,
    };
  }

  if (hostname === "kick.com" || hostname === "www.kick.com") {
    if (!safeChannel(first) || parts.length !== 1) return null;
    return {
      platform: "Kick",
      watchUrl: "https://kick.com/" + first,
      embedUrl: "https://player.kick.com/" + first + "?autoplay=false",
    };
  }
  return null;
}
