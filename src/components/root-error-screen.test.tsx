/**
 * Bug hunt 2026-11-09: a Supabase query error is a plain object ({ code, message }),
 * not an `Error`; the root error screen printed `String(error)` = "[object Object]"
 * (seen live on /partidas/not-a-uuid; the same happens for any loader that throws a
 * database error, e.g. a statement timeout).
 */
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  useRouter: () => ({ invalidate: vi.fn() }),
}));
vi.mock("@/lib/lovable-error-reporting", () => ({ reportLovableError: vi.fn() }));

import { Route } from "@/routes/__root";

const ErrorScreen = Route.options.errorComponent as unknown as (p: { error: unknown; reset: () => void }) => ReactElement;
const show = (error: unknown) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const view = render(<ErrorScreen error={error} reset={() => undefined} />);
  log.mockRestore();
  return view;
};

describe("root error screen", () => {
  it("shows the code and message of a database error object, never [object Object]", () => {
    const { container } = show({ code: "57014", details: null, hint: null, message: "canceling statement due to statement timeout" });
    expect(screen.getByText("Esta página não carregou")).toBeInTheDocument();
    expect(screen.getByText("57014 canceling statement due to statement timeout")).toBeInTheDocument();
    expect(container.textContent).not.toContain("[object Object]");
  });

  it("keeps the message of a real Error and never prints a bare object", () => {
    expect(show(new Error("Falha ao consultar a agenda.")).container.textContent).toContain("Falha ao consultar a agenda.");
    expect(show({}).container.textContent).not.toContain("[object Object]");
  });
});
