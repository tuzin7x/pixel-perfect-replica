import { useState, useEffect } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

import { NAV_CATEGORIES } from "@/lib/nav-config";
export { NAV_CATEGORIES, MOBILE_NAV_ITEMS, HIDDEN_NAV_ITEMS } from "@/lib/nav-config";

function isRouteActive(to: string, currentPath: string | undefined): boolean {
  if (!currentPath) return false;
  // For parent routes, check if current path starts with the route
  if (to !== "/pro-terminal") {
    return currentPath === to || currentPath.startsWith(to + "/");
  }
  return currentPath === to;
}

export function SidebarNav({ unread, isAdmin }: { unread: number; isAdmin: boolean }) {
  const currentPath = useRouterState({ select: (state) => state.location.pathname }).replace(
    /\/$/,
    "",
  );
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  // Auto-expand categories with active children
  useEffect(() => {
    const newExpanded: Record<string, boolean> = {};
    NAV_CATEGORIES.forEach((cat) => {
      const hasActive = cat.items.some((item) => isRouteActive(item.to, currentPath));
      if (hasActive) {
        newExpanded[cat.label] = true;
      }
    });
    setExpandedCategories(newExpanded);
  }, [currentPath]);

  const navItems = NAV_CATEGORIES.filter((cat) => !cat.adminOnly || isAdmin);

  return (
    <nav aria-label="Seções" className="flex flex-col gap-0.5">
      {navItems.map((cat) => {
        const hasMultipleItems = cat.items.length > 1;
        const isActive = cat.items.some((item) => isRouteActive(item.to, currentPath));
        const isExpanded = !hasMultipleItems || (expandedCategories[cat.label] ?? isActive);
        const groupId = `nav-group-${cat.label
          .normalize("NFD")
          .replace(/\p{M}/gu, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")}`;

        return (
          <div key={cat.label} className="space-y-0.5">
            {/* Category toggle button for parent routes */}
            {hasMultipleItems && (
              <button
                onClick={() =>
                  setExpandedCategories((prev) => ({ ...prev, [cat.label]: !isExpanded }))
                }
                className="flex w-full items-center gap-3.5 rounded-xl px-4 py-2 text-left text-[15px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                aria-expanded={isExpanded}
                aria-controls={groupId}
              >
                <cat.icon className="size-[19px] shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{cat.label}</span>
                <ChevronDown
                  className={cn(
                    "size-4 shrink-0 transition-transform duration-200",
                    isExpanded ? "rotate-180" : "",
                  )}
                  aria-hidden="true"
                />
              </button>
            )}

            {/* Nested items - visible when expanded */}
            <div
              id={groupId}
              className={cn("space-y-0.5", hasMultipleItems && "pl-4", !isExpanded && "hidden")}
            >
              {cat.items.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  activeOptions={{ exact: true }}
                  preload="intent"
                  title={item.label}
                  className={cn(
                    "flex items-center gap-3 rounded-xl px-4 py-2 text-[15px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    isRouteActive(item.to, currentPath) &&
                      "bg-gradient-to-r from-primary/45 to-primary/10 font-semibold text-white shadow-[inset_3px_0_0_var(--primary-glow),0_0_18px_-4px_var(--primary)] ring-1 ring-primary/50",
                  )}
                  aria-current={isRouteActive(item.to, currentPath) ? "page" : undefined}
                >
                  <item.icon className="size-[19px] shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.tag && (
                    <span className="rounded-md bg-primary/25 px-1.5 py-0.5 text-[9px] font-bold text-primary-glow">
                      {item.tag}
                    </span>
                  )}
                </Link>
              ))}
            </div>
          </div>
        );
      })}

      {/* Hidden items preserved for future reactivation - NOT displayed */}
    </nav>
  );
}

/** All public destinations and authorized admin destinations remain discoverable
 * on small screens without a horizontal list of twenty links.
 */
export function MobileAllNav({ isAdmin }: { isAdmin: boolean }) {
  return (
    <details className="border-b border-border/60 px-3 pb-2.5 lg:hidden">
      <summary className="cursor-pointer select-none text-xs font-semibold text-foreground">
        Todas as páginas
      </summary>
      <nav aria-label="Menu completo" className="mt-3 max-h-[60vh] space-y-3 overflow-y-auto rounded-xl border border-border/70 bg-card p-3">
        {NAV_CATEGORIES.filter((category) => !category.adminOnly || isAdmin).map((category) => (
          <section key={category.label} aria-label={category.label}>
            <h2 className="px-2 text-xs font-semibold text-muted-foreground">{category.label}</h2>
            <div className="mt-1 grid grid-cols-2 gap-1">
              {category.items.map((item) => (
                <Link key={item.to} to={item.to} preload="intent"
                  className="min-w-0 rounded-lg px-2 py-2.5 text-xs text-foreground hover:bg-accent"
                  activeProps={{ className: "bg-primary/15 font-semibold text-primary" }}>
                  {item.label}
                </Link>
              ))}
            </div>
          </section>
        ))}
      </nav>
    </details>
  );
}

/** All terminal destinations remain reachable when the desktop sidebar is hidden. */
export function TerminalMobileNav({ isAdmin }: { isAdmin: boolean }) {
  const path = useRouterState({ select: (state) => state.location.pathname }).replace(/\/$/, "");
  if (!isAdmin || (path !== "/pro-terminal" && !path.startsWith("/pro-terminal/"))) return null;
  const items = NAV_CATEGORIES.find((cat) => cat.items.some((item) => item.to === "/pro-terminal"))?.items ?? [];
  return (
    <nav aria-label="Seções do terminal" className="mb-5 flex flex-wrap gap-2 lg:hidden">
      {items.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          activeOptions={{ exact: true }}
          aria-current={isRouteActive(item.to, path) ? "page" : undefined}
          className={cn(
            "rounded-lg border px-3 py-2 text-xs",
            isRouteActive(item.to, path) && "border-primary text-primary",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
