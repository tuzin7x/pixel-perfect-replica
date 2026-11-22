import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/pro-terminal")({
  beforeLoad: async ({ context }) => {
    const { currentUserQuery } = await import("@/lib/queries");
    const member = await context.queryClient.ensureQueryData(currentUserQuery);
    if (member?.id !== context.user.id || member.isAdmin !== true) {
      throw redirect({ to: "/painel", replace: true });
    }
  },
  component: Outlet,
});
