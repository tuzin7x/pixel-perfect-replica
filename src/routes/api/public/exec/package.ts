import { createFileRoute } from "@tanstack/react-router";
// Copytrade bot source for the owner's Stockholm server (public code, no secret inside; the key stays on that server).
import source from "../../../../../services/copytrade/package.json?raw";

export const Route = createFileRoute("/api/public/exec/package")({
  server: {
    handlers: {
      GET: async () => new Response(source, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }),
    },
  },
});
