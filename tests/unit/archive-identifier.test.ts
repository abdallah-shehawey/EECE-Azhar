/**
 * archive.org identifiers are permanent and can never be released, and
 * `x-archive-auto-make-bucket` mints one BEFORE archive.org validates the PDF
 * — so every upload its parser refuses leaves an empty item wearing the name.
 * Counting those as taken walked one real book onto `…-v2v-and-v2x-5`.
 * See lib/thesis/archive.server.ts:identifierTaken.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project, ProjectDocument } from "@/lib/schema";

vi.mock("@/lib/env.server", () => ({
  env: { ia: { accessKey: "test-key", secretKey: "test-secret" } },
}));

const { publishToArchive, ArchiveContentRejected } = await import("@/lib/thesis/archive.server");

const BASE = "azhar-eece-2026-adas";

const project = {
  name: "ADAS",
  classYear: "2026",
  department: "ece",
  description: "A project.",
  tracks: [],
  gender: "male",
  team: [{ studentId: "s1", name: "A Student" }],
} as unknown as Project;

const doc = { fileName: "book.pdf", license: "CC BY 4.0", doi: "10.5281/zenodo.1" } as ProjectDocument;

/** What archive.org's metadata API answers for each kind of identifier. */
const free = {};
const ourEmptyShell = (id: string) => ({
  metadata: { identifier: id, contributor: "Al-Azhar University" },
  // Exactly what a rejected upload leaves behind: IA's own bookkeeping, no PDF.
  files: [{ name: `${id}_meta.xml` }, { name: `${id}_files.xml` }, { name: `${id}_archive.torrent` }],
});
const ourItemWithABook = (id: string) => ({
  metadata: { identifier: id, contributor: "Al-Azhar University" },
  files: [{ name: `${id}_meta.xml` }, { name: "book.pdf" }],
});
const somebodyElses = (id: string) => ({
  metadata: { identifier: id, contributor: "Another University" },
  files: [{ name: `${id}_meta.xml` }],
});

let puts: string[] = [];

/** Serves `items` to the metadata API and accepts every PUT, recording where
 *  it went. `putStatus` overrides the upload response for the refusal tests. */
function mockIa(items: Record<string, unknown>, putStatus: { status: number; body: string } | null = null) {
  vi.stubGlobal("fetch", async (input: string, init?: { method?: string }) => {
    const url = String(input);
    if (url.startsWith("https://archive.org/metadata/")) {
      const id = decodeURIComponent(url.slice("https://archive.org/metadata/".length));
      return { ok: true, json: async () => items[id] ?? free } as unknown as Response;
    }
    if (init?.method === "PUT") {
      puts.push(url);
      if (putStatus) {
        return { ok: false, status: putStatus.status, text: async () => putStatus.body } as unknown as Response;
      }
      return { ok: true, status: 200, text: async () => "" } as unknown as Response;
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
}

const run = () =>
  publishToArchive({
    project,
    projectId: "p1",
    doc,
    kind: "thesis",
    stream: new ReadableStream(),
    size: 1234,
  });

const identifierUsed = () => puts[0].replace("https://s3.us.archive.org/", "").split("/")[0];

beforeEach(() => {
  puts = [];
  vi.unstubAllGlobals();
});

describe("archive.org identifier selection", () => {
  it("takes the plain name when nothing holds it", async () => {
    mockIa({});
    await run();
    expect(identifierUsed()).toBe(BASE);
  });

  it("REUSES an empty item we created, instead of burning the next name", async () => {
    mockIa({ [BASE]: ourEmptyShell(BASE) });
    await run();
    expect(identifierUsed()).toBe(BASE);
  });

  it("steps past an item that already holds a document", async () => {
    mockIa({ [BASE]: ourItemWithABook(BASE) });
    await run();
    expect(identifierUsed()).toBe(`${BASE}-2`);
  });

  it("never uploads into a stranger's item, empty or not", async () => {
    mockIa({ [BASE]: somebodyElses(BASE), [`${BASE}-2`]: ourEmptyShell(`${BASE}-2`) });
    await run();
    expect(identifierUsed()).toBe(`${BASE}-2`);
  });

  it("gives up rather than claim a name it could not check", async () => {
    vi.stubGlobal("fetch", async (input: string, init?: { method?: string }) => {
      if (String(input).startsWith("https://archive.org/metadata/")) throw new Error("network down");
      if (init?.method === "PUT") puts.push(String(input));
      return { ok: true, status: 200, text: async () => "" } as unknown as Response;
    });
    await expect(run()).rejects.toThrow(/Could not reach archive\.org/);
    expect(puts).toEqual([]);
  });
});

describe("archive.org content refusal", () => {
  it("classifies 400 BadContent as permanent, so nothing retries the same bytes", async () => {
    mockIa({}, { status: 400, body: "<Error><Code>BadContent</Code><Message>Syntax error detected in pdf data.</Message></Error>" });
    await expect(run()).rejects.toBeInstanceOf(ArchiveContentRejected);
  });

  it("leaves any other failure as an ordinary, retryable error", async () => {
    mockIa({}, { status: 503, body: "slow down" });
    const err = await run().catch((e) => e);
    expect(err).not.toBeInstanceOf(ArchiveContentRejected);
    expect(String(err)).toMatch(/503/);
  });
});
