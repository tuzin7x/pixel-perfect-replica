/**
 * Per-request hand-over between the server loader and the server render (see ./cookie.ts).
 * Keyed by the request's own QueryClient (the router creates one per request), so nothing can
 * leak between visitors, and held weakly, so it dies with the request. On the browser it is
 * always empty.
 */
import type { ComponentType } from "react";
import type { FirstPaintTarget } from "./cookie";

export type FirstPaintView = ComponentType<{ target: FirstPaintTarget }>;

export type FirstPaintRender = {
  target: FirstPaintTarget;
  /**
   * Settles when the visitor's own reads ended (never rejects): the real page component to
   * render with the seeded query cache, or null when anything failed. The document does not
   * wait for it: the page shell is sent at once and this part is streamed when it is ready.
   */
  ready: Promise<FirstPaintView | null>;
};

/** Same condition as the rule that puts the phone backdrop on screen (styles.css,
 * `.hud-backdrop::after`), so the picture announced with the shell is always the one used. */
export const PHONE_BACKDROP_MEDIA = "(max-width: 640px) and (orientation: portrait)";

const byClient = new WeakMap<object, FirstPaintRender>();

export const setFirstPaint = (queryClient: object, value: FirstPaintRender): void => { byClient.set(queryClient, value); };
export const getFirstPaint = (queryClient: object): FirstPaintRender | undefined => byClient.get(queryClient);
