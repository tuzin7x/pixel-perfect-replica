import { createFileRoute } from "@tanstack/react-router";
// The collector source is public (no secret inside); the owner downloads it on her server with curl.
import source from "../../../../../services/live-collector/collector.mjs?raw";

export const Route = createFileRoute("/api/public/live/collector")({
  server: {
    handlers: {
      GET: async () => new Response(source, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } }),
    },
  },
});
