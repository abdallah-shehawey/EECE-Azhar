/**
 * The size bounds on a project's free text. These fields are copied verbatim
 * into the cohort shard every visitor downloads, so an unbounded description
 * is a permanent tax on everyone who opens that campus.
 */
import { describe, expect, it } from "vitest";
import { PROJECT_LIMITS, cleanBody, cleanLine, cleanTracks } from "@/lib/projects/content";

describe("cleanLine", () => {
  it("collapses whitespace and trims", () => {
    expect(cleanLine("  Smart   Irrigation \n System ", 100)).toBe("Smart Irrigation System");
  });

  it("caps at the limit", () => {
    expect(cleanLine("x".repeat(500), 200)).toHaveLength(200);
  });

  it("turns nothing into an empty string rather than 'undefined'", () => {
    expect(cleanLine(undefined, 10)).toBe("");
    expect(cleanLine(null, 10)).toBe("");
  });
});

describe("cleanBody", () => {
  it("keeps the newlines a Markdown description depends on", () => {
    const md = "# Heading\n\n- one\n- two\n\n**bold**";
    expect(cleanBody(md, 1000)).toBe(md);
  });

  it("normalises CRLF so a Windows paste doesn't render double gaps", () => {
    expect(cleanBody("a\r\nb\rc", 100)).toBe("a\nb\nc");
  });

  it("caps a description that would bloat the shard", () => {
    expect(cleanBody("x".repeat(50_000), PROJECT_LIMITS.description)).toHaveLength(PROJECT_LIMITS.description);
  });
});

describe("cleanTracks", () => {
  it("drops blanks and duplicates, keeping the first spelling", () => {
    expect(cleanTracks(["Embedded", "  ", "embedded", "RF"])).toEqual(["Embedded", "RF"]);
  });

  it("caps how many a project can carry", () => {
    const many = Array.from({ length: 100 }, (_, i) => `Track ${i}`);
    expect(cleanTracks(many)).toHaveLength(PROJECT_LIMITS.tracks);
  });

  it("caps the length of any single one", () => {
    expect(cleanTracks(["y".repeat(500)])[0]).toHaveLength(PROJECT_LIMITS.track);
  });

  it("refuses anything that isn't a list", () => {
    expect(cleanTracks("Embedded")).toEqual([]);
    expect(cleanTracks(undefined)).toEqual([]);
  });
});
