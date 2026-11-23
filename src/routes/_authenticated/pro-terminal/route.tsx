import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { terminalKeys } from "@/lib/pro-terminal-view";
import { SuspiciousWalletNotifier } from "@/features/terminal/components/suspicious-notifier";

export const Route = createFileRoute("/_authenticated/pro-terminal")({
  beforeLoad: async ({ context }) => {
    const { currentUserQuery } = await import("@/lib/queries");
    // Recheck the role even if this same session once cached an administrative profile.
    const member = await context.queryClient
      .fetchQuery({ ...currentUserQuery, staleTime: 0, retry: false })
      .catch(() => null);
    if (member?.id !== context.user.id || member.isAdmin !== true) {
      context.queryClient.removeQueries({ queryKey: terminalKeys.all });
      throw redirect({ to: "/painel", replace: true });
    }
  },
  component: FixersLayout,
});

function FixersLayout() {
  return (
    <>
      <SuspiciousWalletNotifier />
      <Outlet />
    </>
  );
}
