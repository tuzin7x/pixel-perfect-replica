import { describe, expect, it } from "vitest";
import { getTwitchParentDomains, parseOfficialStream } from "./streams";

describe("official broadcast links", () => {
  it("accepts YouTube watch, live and short links", () => {
    expect(parseOfficialStream("https://www.youtube.com/watch?v=Abc12_defGH")?.embedUrl)
      .toBe("https://www.youtube-nocookie.com/embed/Abc12_defGH?autoplay=0");
    expect(parseOfficialStream("https://youtu.be/Abc12_defGH")?.platform).toBe("YouTube");
    expect(parseOfficialStream("https://www.youtube.com/live/Abc12_defGH")?.platform).toBe("YouTube");
  });

  it("uses the actual host as Twitch parent", () => {
    const value = parseOfficialStream("https://www.twitch.tv/eslcs", "preview.lovable.app");
    expect(value?.platform).toBe("Twitch");
    expect(value?.embedUrl).toContain("parent=preview.lovable.app");
    expect(parseOfficialStream("https://twitch.tv/eslcs")?.embedUrl).toBeNull();
  });

  it("supports multiple Twitch parent domains when the app is nested in the Lovable editor", () => {
    const ancestors = getTwitchParentDomains(
      "id-preview--project.lovable.app",
      ["https://lovable.dev", "https://lovable.dev/some-page"],
      "https://lovable.dev/projects/example",
    );
    expect(ancestors).toEqual(["id-preview--project.lovable.app", "lovable.dev"]);
    const stream = parseOfficialStream("https://www.twitch.tv/eslcs", ancestors);
    expect(stream?.embedUrl).toContain("parent=id-preview--project.lovable.app");
    expect(stream?.embedUrl).toContain("parent=lovable.dev");
  });

  it("does not accept a referrer URL as the parent parameter itself", () => {
    expect(getTwitchParentDomains("cs2.lovable.app", [], "https://lovable.dev/projects/a"))
      .toEqual(["cs2.lovable.app", "lovable.dev"]);
    expect(getTwitchParentDomains("cs2.lovable.app", ["not-a-url", "https://cs2.lovable.app"]))
      .toEqual(["cs2.lovable.app"]);
  });

  it("supports Kick official player", () => {
    expect(parseOfficialStream("https://kick.com/mychannel")?.embedUrl)
      .toBe("https://player.kick.com/mychannel?autoplay=false");
  });

  it("rejects arbitrary iframes, untrusted origins and URL tricks", () => {
    expect(parseOfficialStream("javascript:alert(1)")).toBeNull();
    expect(parseOfficialStream("https://kick.com.evil.example/mychannel")).toBeNull();
    expect(parseOfficialStream("https://evil.example/embed/123")).toBeNull();
    expect(parseOfficialStream("http://kick.com/mychannel")).toBeNull();
    expect(parseOfficialStream("https://kick.com@evil.example/mychannel")).toBeNull();
    expect(parseOfficialStream("https://www.youtube.com/watch?v=bad-id!")).toBeNull();
  });
});
