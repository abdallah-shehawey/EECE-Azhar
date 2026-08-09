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
/** Holds a document, but not ours — e.g. another cohort's project that
 *  slugifies to the same base, or an item predating the stamp. */
const ourItemWithABook = (id: string, stamp?: string) => ({
  metadata: { identifier: id, contributor: "Al-Azhar University", ...(stamp ? { "eece-document": stamp } : {}) },
  files: [{ name: `${id}_meta.xml` }, { name: "book.pdf" }],
});
const somebodyElses = (id: string) => ({
  metadata: { identifier: id, contributor: "Another University" },
  files: [{ name: `${id}_meta.xml` }],
});

let puts: string[] = [];
/** Metadata rewrites: {identifier, patch} per POST to the metadata API. */
let patches: { id: string; patch: { op: string; path: string; value: unknown }[] }[] = [];

/** Serves `items` to the metadata API and accepts every PUT, recording where
 *  it went. `putStatus` overrides the upload response for the refusal tests. */
function mockIa(items: Record<string, unknown>, putStatus: { status: number; body: string } | null = null) {
  vi.stubGlobal("fetch", async (input: string, init?: { method?: string; body?: URLSearchParams }) => {
    const url = String(input);
    if (url.startsWith("https://archive.org/metadata/")) {
      const id = decodeURIComponent(url.slice("https://archive.org/metadata/".length));
      if (init?.method === "POST") {
        patches.push({ id, patch: JSON.parse(String(init.body?.get("-patch"))) });
        return { ok: true, json: async () => ({ success: true }) } as unknown as Response;
      }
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

const patchedValue = (field: string) =>
  patches[0]?.patch.find((op) => op.path === `/${field}`)?.value;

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
  patches = [];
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

  it("steps past an item holding a document that predates the stamp", async () => {
    mockIa({ [BASE]: ourItemWithABook(BASE) });
    await run();
    expect(identifierUsed()).toBe(`${BASE}-2`);
  });

  it("REPLACES INTO its own item rather than landing beside it", async () => {
    // Three copies of one 62 MB book came from this: re-uploading the same
    // document saw a name holding a file, called it taken, and took the next.
    mockIa({ [BASE]: ourItemWithABook(BASE, "p1/thesis") });
    await run();
    expect(identifierUsed()).toBe(BASE);
  });

  it("does not overwrite a DIFFERENT document that slugifies the same", async () => {
    // The 2026 male and female "V2X - Collision Avoidance" share a base name.
    mockIa({ [BASE]: ourItemWithABook(BASE, "another-project/thesis") });
    await run();
    expect(identifierUsed()).toBe(`${BASE}-2`);
  });

  it("stamps the document it uploaded, so the next attempt can find it", async () => {
    let headers: Record<string, string> = {};
    vi.stubGlobal("fetch", async (input: string, init?: { method?: string; headers?: Record<string, string> }) => {
      if (String(input).startsWith("https://archive.org/metadata/")) {
        return { ok: true, json: async () => free } as unknown as Response;
      }
      headers = init?.headers ?? {};
      puts.push(String(input));
      return { ok: true, status: 200, text: async () => "" } as unknown as Response;
    });
    await run();
    expect(headers["x-archive-meta-eece-document"]).toBe("p1/thesis");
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

describe("re-describing an item we reused", () => {
  it("rewrites a reused shell's metadata, because upload headers only describe a NEW item", async () => {
    // The shell was left by an attempt made when the document had a different
    // DOI; the item would otherwise keep pointing at the superseded record.
    mockIa({
      [BASE]: {
        metadata: { identifier: BASE, contributor: "Al-Azhar University", "external-identifier": "urn:doi:10.5281/zenodo.OLD" },
        files: [{ name: `${BASE}_meta.xml` }],
      },
    });

    await run();

    expect(identifierUsed()).toBe(BASE);
    expect(patches).toHaveLength(1);
    expect(patches[0].id).toBe(BASE);
    expect(patchedValue("external-identifier")).toBe("urn:doi:10.5281/zenodo.1");
    expect(patchedValue("eece-document")).toBe("p1/thesis");
    expect(patchedValue("creator")).toEqual(["A Student"]);
    // Set at creation and refused afterwards — see the header block.
    expect(patchedValue("collection")).toBeUndefined();
    expect(patchedValue("mediatype")).toBeUndefined();
  });

  it("leaves a freshly created item alone — its headers already described it", async () => {
    mockIa({});
    await run();
    expect(patches).toEqual([]);
  });

  it("does not fail the mirror when the rewrite fails — the file is already up", async () => {
    mockIa({ [BASE]: ourEmptyShell(BASE) });
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: string, init?: { method?: string }) => {
      if (String(input).startsWith("https://archive.org/metadata/") && init?.method === "POST") {
        return { ok: true, json: async () => ({ success: false, error: "nope" }) } as unknown as Response;
      }
      return (original as typeof fetch)(input as never, init as never);
    });

    await expect(run()).resolves.toMatchObject({ archiveIdentifier: BASE });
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
