import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { friendlyErrorMessage } from "./friendly-error";

/**
 * Designer v1 (rubric item 6): visible UI text is pt-BR. Owner-defined product names stay as they
 * are ("Bot WinRate", "WinRate", "7x Bot", "Coins", "Skippar", "Polymarket", team names), but the
 * English menu/page words the evaluation found ("Dashboard", "Updates", "Histórico & Backtest",
 * "Prediction Arena", "My Bets", "Leaderboard", "Live", "Pro Terminal") must not come back.
 */
const FORBIDDEN: [RegExp, string][] = [
  [/\bDashboard\b/, "Dashboard → Painel"],
  [/\bUpdates\b/, "Updates → Novidades"],
  [/\bBacktests?\b/, "Backtest → teste retroativo"],
  [/\bMY BETS\b|\bMy Bets\b/, "My Bets → Meus Palpites"],
  [/\bPrediction Arena\b/, "Prediction Arena → Arena de Palpites"],
  [/\bLeaderboard\b/, "Leaderboard → Classificação"],
  [/\bPro Terminal\b/, "Pro Terminal → Terminal Pro"],
  [/\bWalk-forward\b/, "Walk-forward → janela móvel"],
  [/\b(Loading|Retry|Show more|Sign in|Log ?out|Settings)\b/, "texto em inglês"],
  [/^\s*Live\s*$/, "Live → Ao vivo"],
];

function uiFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "ui" || name === "api") continue; // shadcn primitives; API routes have no UI
      uiFiles(p, out);
    } else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) && !/admin/.test(name)) out.push(p);
  }
  return out;
}
/** Text a user can see from one source line: string literals, JSX text between tags, and lines
 * that are pure JSX text. Identifiers (component names, icon imports) are not copy. */
function copySegments(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`([^`]*)`/g)) out.push(m[1] ?? m[2] ?? m[3] ?? "");
  for (const m of line.matchAll(/>([^<>{}]+)</g)) out.push(m[1]!);
  const bare = line.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`/g, "");
  if (/[A-Za-zÀ-ú]/.test(bare) && !/[=(){};<>[\]]/.test(bare) && !/^\s*(\w+:\s*)?\w+,\s*$/.test(bare)) out.push(bare); // "Settings," / "component: Dashboard," = code
  return out;
}
/** Removes comments so explanatory English in code comments does not count. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

describe("visible copy is pt-BR (designer v1)", () => {
  const files = [...uiFiles("src/components"), ...uiFiles("src/routes")];
  it("scans the member and public UI", () => {
    expect(files.length).toBeGreaterThan(40);
  });
  it("no English menu/page words in components and routes", () => {
    const hits: string[] = [];
    for (const f of files) {
      const lines = stripComments(readFileSync(f, "utf8")).split("\n");
      lines.forEach((line, i) => {
        if (/^\s*import\b/.test(line)) return;
        for (const seg of copySegments(line))
          for (const [re, why] of FORBIDDEN) if (re.test(seg)) hits.push(`${f}:${i + 1} (${why}): ${seg.trim().slice(0, 90)}`);
      });
    }
    expect(hits).toEqual([]);
  });
  it("side menu labels", async () => {
    const src = readFileSync("src/lib/nav-config.ts", "utf8");
    const labels = [...src.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
    expect(labels).toContain("Ao vivo");
    expect(labels).toContain("Histórico");
    expect(labels).toContain("7x Predict");
    expect(labels).toContain("Novidades");
    expect(labels).toContain("Histórico e testes");
    expect(labels).toContain("Arena de Palpites");
  });
});

describe("friendlyErrorMessage: technical errors never reach the screen", () => {
  it.each([
    ["Invariant failed", "O servidor respondeu de um jeito inesperado."],
    ["Failed to fetch", "Sem conexão com o servidor."],
    ["canceling statement due to statement timeout", "O servidor demorou demais para responder."],
    ["Internal Server Error", "O servidor está com problema agora."],
    ["TypeError: x is undefined\n    at foo (bar.js:1:2)", "Erro inesperado."],
  ])("%s", (raw, expected) => {
    expect(friendlyErrorMessage(new Error(raw))).toBe(expected);
  });
  it("keeps short messages already written in pt-BR", () => {
    expect(friendlyErrorMessage(new Error("Fonte temporariamente indisponível"))).toBe("Fonte temporariamente indisponível");
  });
});
