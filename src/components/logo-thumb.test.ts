import { describe, expect, it } from "vitest";
import { logoThumb } from "./pick-card";

describe("logoThumb", () => {
  it("points PandaScore team logos to their thumbnail", () => {
    expect(logoThumb("https://cdn-api.pandascore.co/images/team/image/137699/442px_fokus_allmode.png"))
      .toBe("https://cdn-api.pandascore.co/images/team/image/137699/thumb_442px_fokus_allmode.png");
  });
  it("leaves thumbnails, other paths and other hosts untouched", () => {
    for (const u of [
      "https://cdn-api.pandascore.co/images/team/image/137699/thumb_442px_fokus_allmode.png",
      "https://cdn-api.pandascore.co/images/player/image/1/x.png",
      "https://example.com/images/team/image/1/x.png",
      "https://cdn-api.pandascore.co/images/team/image/1/x.png?v=2",
    ]) expect(logoThumb(u)).toBe(u);
  });
});
