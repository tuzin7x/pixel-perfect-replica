import { useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { NAV_CATEGORIES, destinationFor, workspaceFor } from "@/lib/nav-config";
export { NAV_CATEGORIES, MOBILE_NAV_ITEMS, HIDDEN_NAV_ITEMS } from "@/lib/nav-config";

const usePath = () => useRouterState({ select: (state) => state.location.pathname }).replace(/\/$/, "") || "/";

/** Five task-oriented destinations, plus "Ajustes" in the footer. */
export function SidebarNav({ isAdmin }: { unread?: number; isAdmin: boolean }) {
  const path = usePath();
  const active = destinationFor(path);
  const cats = NAV_CATEGORIES.filter((c) => (!c.adminOnly || isAdmin) && !(c.hideForAdmin && isAdmin));
  const render = (list: typeof cats) =>
    list.map((cat) => {
      const item = cat.items[0]!;
      const on = active === item.to || path === item.to;
      return (
        <Link
          key={item.to}
          to={item.to}
          preload="intent"
          aria-current={on ? "page" : undefined}
          className={cn(
            "flex min-h-11 items-center gap-3 rounded-xl px-4 py-2 text-[15px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            on && "bg-primary/15 font-semibold text-white ring-1 ring-primary/40 shadow-[inset_3px_0_0_var(--primary)]",
          )}
        >
          <item.icon className="size-[19px] shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
        </Link>
      );
    });
  return (
    <nav aria-label="Seções" className="flex h-full flex-col gap-0.5">
      {render(cats.filter((c) => !c.footer))}
      <div className="mt-3 border-t border-sidebar-border pt-3">{render(cats.filter((c) => c.footer))}</div>
    </nav>
  );
}

/** Contextual sub-tabs of the current workspace, at the top of the content (desktop and phone). */
export function WorkspaceTabs({ isAdmin, isOwner = false, userName = null }: { isAdmin: boolean; isOwner?: boolean; userName?: string | null }) {
  const path = usePath();
  const [open, setOpen] = useState(false);
  const w = workspaceFor(path);
  if (!w || (w.adminOnly && !isAdmin)) return null;
  const tabs = w.tabs.filter((t) => (!t.adminOnly || isAdmin) && (!t.ownerOnly || isOwner));
  if (tabs.length < 2) return null;
  const activeTab = [...tabs].sort((a, b) => b.to.length - a.to.length).find((t) => path === t.to || path.startsWith(t.to + "/"));
  // Secondary pages stay one click away behind "Mais" (shown open while you are on one of them).
  const extra = tabs.filter((t) => t.more);
  const showMore = open || !!activeTab?.more;
  const visible = tabs.filter((t) => !t.more || showMore);
  return (
    <nav aria-label={`Seções de ${w.label}`} className="mb-5 -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {visible.map((t) => {
        const on = activeTab?.to === t.to;
        return (
          <Link
            key={t.to}
            to={t.to}
            preload="intent"
            title={t.hint}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              on ? "border-primary/60 bg-primary/15 text-foreground" : "border-border/70 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
            )}
          >
            <t.icon className="size-4" aria-hidden="true" />
            {t.userLabel && userName ? userName : t.label}
          </Link>
        );
      })}
      {extra.length > 0 && !activeTab?.more && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={showMore}
          className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full border border-border/70 px-3.5 text-sm font-medium text-muted-foreground hover:text-foreground">
          {showMore ? "Menos" : "Mais"}
        </button>
      )}
    </nav>
  );
}

/** Kept for older imports: the workspace tabs replace the terminal-only mobile nav. */
export const TerminalMobileNav = WorkspaceTabs;
