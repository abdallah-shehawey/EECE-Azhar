/**
 * The size bounds on a project's free text. These fields are copied verbatim
 * into the cohort shard every visitor downloads, so an unbounded description
 * is a permanent tax on everyone who opens that campus.
 */
import { describe, expect, it } from "vitest";
import { PROJECT_LIMITS, cleanBody, cleanLine, cleanRepos, cleanTracks } from "@/lib/projects/content";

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

describe("cleanRepos", () => {
  it("keeps the name beside the link, and omits it when there isn't one", () => {
    expect(
      cleanRepos([
        { url: "https://github.com/team/app", label: "  Mobile app " },
        { url: "https://github.com/team/api" },
      ])
    ).toEqual([
      { url: "https://github.com/team/app", label: "Mobile app" },
      { url: "https://github.com/team/api" },
    ]);
  });

  it("reads the old single-string shape as a one-row list", () => {
    expect(cleanRepos("https://github.com/team/app")).toEqual([{ url: "https://github.com/team/app" }]);
    expect(cleanRepos("")).toEqual([]);
    expect(cleanRepos(undefined)).toEqual([]);
  });

  it("drops a row with no URL, whatever it is named", () => {
    expect(cleanRepos([{ url: "  ", label: "Backend" }, { url: "github.com/team/app" }])).toEqual([
      { url: "github.com/team/app" },
    ]);
  });

  it("keeps the shapes a repository is actually pasted in", () => {
    expect(cleanRepos(["github.com/team/app", "git@github.com:team/api.git"])).toEqual([
      { url: "github.com/team/app" },
      { url: "git@github.com:team/api.git" },
    ]);
  });

  it("refuses a scheme that could execute — the href lands in the card", () => {
    expect(cleanRepos(["javascript:alert(1)", "data:text/html,<script>", "vbscript:x"])).toEqual([]);
  });

  it("deduplicates by URL, keeping the first row", () => {
    expect(
      cleanRepos([
        { url: "https://github.com/team/app", label: "App" },
        { url: "https://github.com/team/app/", label: "Again" },
      ])
    ).toEqual([{ url: "https://github.com/team/app", label: "App" }]);
  });

  it("caps how many a project can carry, and how long a name is", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ url: `https://github.com/team/r${i}` }));
    expect(cleanRepos(many)).toHaveLength(PROJECT_LIMITS.repos);
    expect(cleanRepos([{ url: "https://github.com/team/app", label: "z".repeat(300) }])[0].label)
      .toHaveLength(PROJECT_LIMITS.repoLabel);
  });
});
