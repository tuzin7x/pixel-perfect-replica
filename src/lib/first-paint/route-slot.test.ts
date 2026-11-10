/**
 * The stand-in of the signed-in layout on the server (performance v2, 2026-11-10), read from
 * the source so a later edit cannot quietly undo it:
 *  - it is never a lazy chunk. This project splits `pendingComponent` by default; on the server
 *    the stand-in is the Suspense fallback of an `ssr: false` route, and a fallback that suspends
 *    while its chunk loads (the first request of every server start / worker isolate) made
 *    React's streaming renderer throw "A previously unvisited boundary must have exactly one
 *    root segment" and cut the document in the middle, for EVERY signed-in page, cookie or not;
 *  - the backdrop picture it announces is the one the stylesheet uses, under the same condition.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PHONE_BACKDROP_MEDIA } from "./store";

const read = (p: string) => readFileSync(resolve(__dirname, "../../..", p), "utf8");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

describe("the stand-in of the signed-in layout", () => {
  it("is kept out of the lazy route chunks (only the layout component is split)", () => {
    // the reason the route needs its own grouping: the project default splits pending components
    expect(code("vite.config.ts")).toMatch(/defaultBehavior:[^\n]*\["pendingComponent"\]/);
    const route = code("src/routes/_authenticated/route.tsx");
    expect(route).toMatch(/pendingComponent:\s*AuthenticatedPending/);
    const groupings = /codeSplitGroupings:\s*(\[[^\n]*\]),/.exec(route)?.[1];
    expect(groupings).toBeDefined();
    expect(JSON.parse(groupings!)).toEqual([["component"]]);
  });

  it("is never held on screen for a minimum time, and never shown on a client navigation", async () => {
    // Read from the real route object. With a pending component and the router's default
    // `pendingMinMs` (500 ms), a route hydrated as pending is kept on its stand-in for 500 ms
    // counted from the end of its own load: every signed-in page appeared ~0,5 s later
    // (measured: /modelos 508 -> 943 ms). The stand-in is an empty slot or the server's first
    // screen, never a spinner, so there is nothing to keep from flashing.
    const { Route } = await import("@/routes/_authenticated/route");
    expect(Route.options.pendingComponent).toBeTypeOf("function");
    expect(Route.options.pendingMinMs).toBe(0);
    expect(Route.options.pendingMs).toBe(Number.POSITIVE_INFINITY);
    expect(Route.options.ssr).toBe(false);
  });

  it("announces the phone backdrop only next to the server's first screen, under the stylesheet's own condition", () => {
    const css = read("src/styles.css");
    const rule = /@media ([^{]+?)\s*\{\s*\.hud-backdrop::after \{ background-image: url\("\.\/assets\/hero-operator-phone\.jpg"\); \}/.exec(css);
    expect(rule?.[1]).toBe(PHONE_BACKDROP_MEDIA);
    const route = code("src/routes/_authenticated/route.tsx");
    expect(route).toMatch(/import heroPhone from "@\/assets\/hero-operator-phone\.jpg"/);
    expect(route).toMatch(/<link rel="preload" as="image" href=\{heroPhone\} media=\{PHONE_BACKDROP_MEDIA\} \/>/);
    // without the cookie (no first paint registered) the old empty slot is returned before it
    expect(route.indexOf("if (!firstPaint) return <FirstPaintHolder />")).toBeGreaterThan(-1);
    expect(route.indexOf("if (!firstPaint) return <FirstPaintHolder />")).toBeLessThan(route.indexOf('<link rel="preload"'));
    // an image at its default (low) priority: it never goes ahead of the stylesheet or the scripts
    expect(route).not.toMatch(/fetchPriority/i);
  });
});
