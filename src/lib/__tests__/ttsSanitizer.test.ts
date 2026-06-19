import { describe, it, expect } from "vitest";
import { sanitizeForTTS } from "../ttsSanitizer";

describe("sanitizeForTTS", () => {
  it("strips a level-3 heading marker", () => {
    expect(sanitizeForTTS("### Chapter 2: The Mustache and the Overalls")).toBe(
      "Chapter 2: The Mustache and the Overalls",
    );
  });

  it("strips level-1 through level-6 heading markers", () => {
    for (let i = 1; i <= 6; i++) {
      const marker = "#".repeat(i);
      expect(sanitizeForTTS(`${marker} Title`)).toBe("Title");
    }
  });

  it("strips heading markers on every line in a multi-line text", () => {
    const input = [
      "# Book One",
      "",
      "## Part 1",
      "",
      "### Chapter 2: The Mustache and the Overalls",
      "",
      "Some body text.",
    ].join("\n");
    const expected = [
      "Book One",
      "",
      "Part 1",
      "",
      "Chapter 2: The Mustache and the Overalls",
      "",
      "Some body text.",
    ].join("\n");
    expect(sanitizeForTTS(input)).toBe(expected);
  });

  it("tolerates leading whitespace before the heading marker", () => {
    expect(sanitizeForTTS("   ## Indented heading")).toBe("Indented heading");
  });

  it("leaves '#' inside text alone", () => {
    expect(sanitizeForTTS("She loves the band #1 Hits.")).toBe(
      "She loves the band #1 Hits.",
    );
  });

  it("leaves '#' with no following whitespace alone (hashtags, C#)", () => {
    expect(sanitizeForTTS("#hashtag and C# code")).toBe(
      "#hashtag and C# code",
    );
  });

  it("does not strip 7+ hash marks (not a valid markdown heading)", () => {
    expect(sanitizeForTTS("####### Too many hashes")).toBe(
      "####### Too many hashes",
    );
  });

  it("returns empty string unchanged", () => {
    expect(sanitizeForTTS("")).toBe("");
  });

  it("returns plain text unchanged", () => {
    const text = "Hello world. This is plain prose.";
    expect(sanitizeForTTS(text)).toBe(text);
  });
});
