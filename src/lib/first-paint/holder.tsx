/**
 * Browser side of the server-rendered first paint (see ./cookie.ts).
 *
 * For a request that carried the access-token mirror the server sends a slot,
 * `<div data-7x-first-paint>`, and streams the first screen of the Painel / match page into
 * it as HTML. The browser does NOT hydrate that markup: it keeps it on screen as inert HTML
 * (no data is serialised for it, no hydration work, nothing to mismatch) while the page loads
 * exactly as before (local session, loaders), and the real page replaces it in one commit.
 * Without the slot everything here renders nothing, as before.
 */
import { startTransition, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

export const FIRST_PAINT_ATTR = "data-7x-first-paint";

type Slot = { path: string; html: string } | null;
/** undefined = the document was not inspected yet. */
let slot: Slot | undefined;
/** The element that currently holds the server's nodes (they are moved, never parsed twice). */
let liveHolder: HTMLElement | null = null;
/** Path of the document this tab was opened on; only that first page can own a first paint. */
const bootPath: string | null = typeof location === "undefined" ? null : location.pathname;
let bootDone = false;

function findSlot(): Slot {
  if (typeof document === "undefined") return null;
  if (slot === undefined) {
    const el = document.querySelector<HTMLElement>(`[${FIRST_PAINT_ATTR}]`);
    slot = el ? { path: location.pathname, html: el.innerHTML } : null;
    liveHolder = el;
  }
  return slot;
}

/** True while the document's own first page is still loading (never after a navigation). */
const booting = (): boolean =>
  !bootDone && typeof location !== "undefined" && location.pathname === bootPath;

/**
 * True on the server and while the document's own first page is still loading in the browser;
 * false after it mounted and on every client navigation. The Painel draws its list a few rows
 * at a time only in this phase (lib/progressive-rows.ts): on a navigation the whole list is
 * drawn at once, as before, so the router restores the scroll position over a complete page.
 */
export const firstPageLoad = (): boolean => typeof location === "undefined" || booting();

/** The server sent a first-paint slot for this document and its page is still the one loading. */
function slotHtml(): string | null {
  const s = findSlot();
  return s && booting() && location.pathname === s.path ? s.html : null;
}

/**
 * True while the server's first screen is really on screen: the slot exists and already holds
 * markup (an empty slot, a pending or an errored server boundary is not a first paint).
 */
export function firstPaintOnScreen(): boolean {
  if (slotHtml() === null || !liveHolder) return false;
  return Array.from(liveHolder.children).some((c) => c.tagName !== "TEMPLATE");
}

/** The first page mounted or the visitor went elsewhere: the server markup is never shown again. */
export function endFirstPaintBoot(): void {
  bootDone = true;
  slot = null;
  liveHolder = null;
}

/** Tests only. */
export function resetFirstPaintBootForTests(): void {
  bootDone = false;
  slot = undefined;
  liveHolder = null;
}

const noSubscription = () => () => {};

/**
 * The server's first-paint slot as inert markup; `otherwise` when the server sent none.
 *
 * While the page loads, the router shows this in up to three places in turn (the hydrated
 * slot, the pending slot, the route's own gate). Only the instance that hydrates the server's
 * `<div>` is given an HTML string (what is already there, so React leaves the nodes alone);
 * the later ones take over the SAME nodes by moving them, instead of parsing and building
 * 60-90 KB of markup again on a phone. Moving the nodes also keeps the server's stream working
 * when the first screen arrives after hydration: its placeholder travels with them.
 */
export function FirstPaintHolder({ otherwise = null }: { otherwise?: ReactNode }) {
  const html = slotHtml();
  // True only for the render that hydrates server markup; fixed for the life of the instance.
  const hydrating = useRef(useSyncExternalStore(noSubscription, () => false, () => true)).current;
  // One object for the life of the instance: React sets innerHTML again whenever this prop is a
  // new object, even with the same string, which would rebuild every node on a re-render.
  const inner = useRef({ __html: html ?? "" }).current;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || hydrating) return;
    const from = liveHolder;
    if (from && from !== el) while (from.firstChild) el.appendChild(from.firstChild);
    liveHolder = el;
  }, [hydrating, html]);
  if (html === null) return <>{otherwise}</>;
  if (hydrating) return <div data-7x-first-paint="" suppressHydrationWarning dangerouslySetInnerHTML={inner} />;
  return <div ref={ref} data-7x-first-paint="" />;
}

/**
 * Route component wrapper for the two server-rendered pages. On the document's first page the
 * real page is rendered in a transition: React slices that render (no single long task) while
 * the server markup, or nothing as before, stays on screen, then swaps in one commit. After any
 * navigation, and on the server, the children render at once, exactly as before.
 */
export function FirstPaintGate({ children }: { children: ReactNode }) {
  const [show, setShow] = useState(() => !booting());
  useEffect(() => {
    if (show) endFirstPaintBoot();
    else startTransition(() => setShow(true));
  }, [show]);
  return show ? <>{children}</> : <FirstPaintHolder />;
}
