import { createFileRoute } from "@tanstack/react-router";
// Chart service package.json for the owner's Stockholm server (public, no secret inside).
import source from "../../../../../services/charts/package.json?raw";

export const Route = createFileRoute("/api/public/charts/package")({
  server: {
    handlers: {
      GET: async () => new Response(source, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }),
    },
  },
});
