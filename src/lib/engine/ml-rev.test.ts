import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ML_PIPELINE_REV } from "./ml-rev";

describe("ML_PIPELINE_REV", () => {
  it("is the PIPELINE_REV of ml/cs2ml/models.py (one revision, never two copies that drift)", () => {
    const py = readFileSync(join(process.cwd(), "ml/cs2ml/models.py"), "utf8");
    const m = /^PIPELINE_REV\s*=\s*"([^"]+)"/m.exec(py);
    expect(m?.[1]).toBe(ML_PIPELINE_REV);
  });
});
