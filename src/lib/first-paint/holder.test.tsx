/**
 * Browser side of the first paint (performance v2, 2026-11-10): the server's markup is kept on
 * screen as inert HTML until the real page mounts; without it nothing changes (the old path).
 */
import { useLayoutEffect, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { FirstPaintGate, FirstPaintHolder, endFirstPaintBoot, firstPageLoad, firstPaintOnScreen, resetFirstPaintBootForTests } from "./holder";

const SERVER_HTML = '<!--$--><section class="hud-backdrop"><b data-pick="selected">BoyBand 69,4%</b></section><!--/$-->';
/** What the server sends first when the reads are still running: React's pending boundary. */
const PENDING_HTML = '<!--$?--><template id="B:0"></template><!--/$-->';

function serverDocument(inner = SERVER_HTML) {
  const root = document.createElement("div");
  root.innerHTML = `<div data-7x-first-paint="">${inner}</div>`;
  document.body.appendChild(root);
  return root;
}

/**
 * Records what is in `host` at React's FIRST commit, before any effect or transition ran. The
 * final HTML cannot tell "rendered at once" from "deferred and then rendered": `render` only
 * returns after both.
 */
function FirstCommit({ host, seen, children }: { host: HTMLElement; seen: string[]; children: ReactNode }) {
  useLayoutEffect(() => { seen.push(host.innerHTML); }, [host, seen]);
  return <>{children}</>;
}
function newHost() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  return host;
}

beforeEach(() => { document.body.innerHTML = ""; window.history.replaceState({}, "", "/"); resetFirstPaintBootForTests(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("without a server slot (no cookie: the server never read anything)", () => {
  it("renders nothing of its own: exactly the old empty slot", () => {
    expect(firstPaintOnScreen()).toBe(false);
    const { container } = render(<FirstPaintHolder />);
    expect(container.innerHTML).toBe("");
    cleanup();
    render(<FirstPaintHolder otherwise={<p>carregando</p>} />);
    expect(screen.getByText("carregando")).toBeInTheDocument();
  });
});

describe("with the server's first screen", () => {
  it("hydrates over it without touching a node and without a hydration error", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = serverDocument();
    const node = root.querySelector("b")!;
    await act(async () => { render(<FirstPaintHolder />, { container: root, hydrate: true }); });
    expect(firstPaintOnScreen()).toBe(true);
    expect(root.querySelector("b")).toBe(node);
    expect(root.querySelector("[data-7x-first-paint]")!.innerHTML).toBe(SERVER_HTML);
    expect(errors).not.toHaveBeenCalled();
  });

  it("the next stand-in takes over the same nodes instead of building them again", async () => {
    const root = serverDocument();
    const node = root.querySelector("b")!;
    await act(async () => { render(<FirstPaintHolder />, { container: root, hydrate: true }); });
    // The router then shows the stand-in elsewhere (pending slot, route gate): a new instance.
    const next = document.createElement("div");
    document.body.appendChild(next);
    render(<FirstPaintHolder />, { container: next });
    expect(next.querySelector("b")).toBe(node);
    expect(next.textContent).toBe("BoyBand 69,4%");
    expect(root.querySelector("b")).toBeNull();
    expect(firstPaintOnScreen()).toBe(true);
  });

  it("is dropped for good once the real page mounted or the visitor went elsewhere", () => {
    serverDocument();
    expect(firstPaintOnScreen()).toBe(true);
    window.history.pushState({}, "", "/bot-winrate");
    expect(firstPaintOnScreen()).toBe(false);
    expect(render(<FirstPaintHolder />).container.innerHTML).toBe("");
    cleanup();
    window.history.pushState({}, "", "/");
    expect(firstPaintOnScreen()).toBe(true);
    endFirstPaintBoot();
    expect(firstPaintOnScreen()).toBe(false);
    expect(render(<FirstPaintHolder />).container.innerHTML).toBe("");
  });
});

describe("with a slot whose first screen is not there (yet)", () => {
  it("an empty, pending or errored server boundary is not a first paint, and hydrates cleanly", async () => {
    for (const inner of ["", "<!--$--><!--/$-->", PENDING_HTML, '<!--$!--><template data-dgst="x"></template><!--/$-->']) {
      document.body.innerHTML = "";
      resetFirstPaintBootForTests();
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const root = serverDocument(inner);
      await act(async () => { render(<FirstPaintHolder />, { container: root, hydrate: true }); });
      expect(firstPaintOnScreen(), inner).toBe(false);
      expect(root.querySelector("[data-7x-first-paint]")!.innerHTML).toBe(inner);
      expect(errors, inner).not.toHaveBeenCalled();
      cleanup();
      errors.mockRestore();
    }
  });

  it("the stream's placeholder travels with the nodes, so a late first screen still lands", async () => {
    const root = serverDocument(PENDING_HTML);
    await act(async () => { render(<FirstPaintHolder />, { container: root, hydrate: true }); });
    const next = document.createElement("div");
    document.body.appendChild(next);
    render(<FirstPaintHolder />, { container: next });
    const placeholder = document.getElementById("B:0")!;
    expect(next.contains(placeholder)).toBe(true);
    // what React's inline script does when the streamed part arrives
    placeholder.replaceWith(Object.assign(document.createElement("section"), { textContent: "BoyBand 69,4%" }));
    expect(next.textContent).toBe("BoyBand 69,4%");
    expect(firstPaintOnScreen()).toBe(true);
  });
});

describe("FirstPaintGate", () => {
  it("keeps the server markup until the real page is rendered, then shows only the page", async () => {
    const root = serverDocument();
    const node = root.querySelector("b")!;
    const host = newHost();
    const seen: string[] = [];
    await act(async () => { render(<FirstPaintHolder />, { container: root, hydrate: true }); });
    await act(async () => {
      render(<FirstCommit host={host} seen={seen}><FirstPaintGate><main>pagina real</main></FirstPaintGate></FirstCommit>, { container: host });
    });
    // First commit: the server's own nodes (moved, not rebuilt), and nothing of the page yet;
    // the page is rendered afterwards, in a transition.
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("BoyBand 69,4%");
    expect(seen[0]).not.toContain("pagina real");
    expect(node.isConnected).toBe(false);
    expect(screen.getByText("pagina real")).toBeInTheDocument();
    expect(host.querySelector("[data-7x-first-paint]")).toBeNull();
    // Booting is over: a later mount (client navigation back to the page) renders at once.
    expect(firstPaintOnScreen()).toBe(false);
  });

  it("firstPageLoad: true while the document's first page loads, false once it mounted or the visitor navigated", async () => {
    // the page inside the gate is rendered while the first page is still loading
    const during: boolean[] = [];
    const Page = () => { during.push(firstPageLoad()); return <main>pagina</main>; };
    expect(firstPageLoad()).toBe(true);
    await act(async () => { render(<FirstPaintGate><Page /></FirstPaintGate>); });
    expect(during[0]).toBe(true);
    expect(firstPageLoad()).toBe(false);
    cleanup();
    // a page the tab did not open on is never a first page load
    resetFirstPaintBootForTests();
    window.history.pushState({}, "", "/painel");
    expect(firstPageLoad()).toBe(false);
  });

  it("without a server slot the first page is still rendered in a transition (the slot stays empty meanwhile)", () => {
    const host = newHost();
    const seen: string[] = [];
    render(<FirstCommit host={host} seen={seen}><FirstPaintGate><main>pagina real</main></FirstPaintGate></FirstCommit>, { container: host });
    expect(seen).toEqual([""]);
    expect(host.innerHTML).toBe("<main>pagina real</main>");
  });

  it("after the first page, or on a page the tab did not open on, children are in the FIRST commit (never deferred)", () => {
    // Even with the server's slot still in the document: a navigation never waits behind it.
    serverDocument();
    endFirstPaintBoot();
    let host = newHost();
    let seen: string[] = [];
    render(<FirstCommit host={host} seen={seen}><FirstPaintGate><main>direto</main></FirstPaintGate></FirstCommit>, { container: host });
    expect(seen).toEqual(["<main>direto</main>"]);
    expect(host.innerHTML).toBe("<main>direto</main>");
    cleanup();
    resetFirstPaintBootForTests();
    window.history.pushState({}, "", "/painel");
    host = newHost();
    seen = [];
    render(<FirstCommit host={host} seen={seen}><FirstPaintGate><main>navegou</main></FirstPaintGate></FirstCommit>, { container: host });
    expect(seen).toEqual(["<main>navegou</main>"]);
    expect(host.innerHTML).toBe("<main>navegou</main>");
  });
});
