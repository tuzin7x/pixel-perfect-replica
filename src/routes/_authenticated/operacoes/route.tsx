import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/operacoes")({
  beforeLoad: async ({ context }) => {
    const { currentUserQuery } = await import("@/lib/queries");
    // Recheck the role even if this same session once cached an administrative profile.
    const member = await context.queryClient
      .fetchQuery({ ...currentUserQuery, staleTime: 0, retry: false })
      .catch(() => null);
    if (member?.id !== context.user.id || member.isAdmin !== true) {
      context.queryClient.removeQueries({ queryKey: ["operations"] });
      throw redirect({ to: "/inicio", replace: true });
    }
  },
  component: Outlet,
});
