import { createFileRoute } from "@tanstack/react-router";
// Copytrade bot source for the owner's Stockholm server (public code, no secret inside; the key stays on that server).
import source from "../../../../../services/copytrade/bot.mjs?raw";

export const Route = createFileRoute("/api/public/exec/bot")({
  server: {
    handlers: {
      GET: async () => new Response(source, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } }),
    },
  },
});
