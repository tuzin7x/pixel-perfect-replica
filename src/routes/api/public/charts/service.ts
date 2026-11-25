import { createFileRoute } from "@tanstack/react-router";
// Chart service source for the owner's Stockholm server (public code, no secret inside).
import source from "../../../../../services/charts/charts.mjs?raw";

export const Route = createFileRoute("/api/public/charts/service")({
  server: {
    handlers: {
      GET: async () => new Response(source, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } }),
    },
  },
});
