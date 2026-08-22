/**
 * A finished archive.org mirror has to reach the READER, and the public card
 * is an R2 projection — Firestore alone changes nothing there. Two independent
 * ways that broke, both covered here:
 *
 *  - the cron finished a mirror and never marked the cohort dirty, so the card
 *    said "mirror pending" until an unrelated edit republished it;
 *  - while the mirror leg holds its `publishing` claim, the projection dropped
 *    the document entirely — taking a live, citable book off the public card.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import type { S3Client } from "@aws-sdk/client-s3";
import { FakeFieldValue, FakeFirestore } from "./fake-firestore";
import type { ProjectCard } from "@/lib/manifest";
import type { ProjectDocument } from "@/lib/schema";

const db = new FakeFirestore();

vi.mock("@/lib/firebase/admin", () => ({ adminDb: db }));
vi.mock("firebase-admin/firestore", async (orig) => ({
  ...(await orig<typeof import("firebase-admin/firestore")>()),
  FieldValue: FakeFieldValue,
}));
vi.mock("@/lib/thesis/r2-staging.server", () => ({
  getObjectStream: async () => ({ body: new ReadableStream(), size: 10 }),
  isStagingKey: (k: unknown) => typeof k === "string" && k.startsWith("staging/thesis/"),
  del: async () => {},
}));
vi.mock("@/lib/thesis/archive.server", () => ({
  publishToArchive: async () => ({
    archiveIdentifier: "azhar-eece-2026-adas",
    archiveUrl: "https://archive.org/details/azhar-eece-2026-adas",
    archiveDownloadUrl: "https://archive.org/download/azhar-eece-2026-adas/book.pdf",
  }),
  ArchiveContentRejected: class ArchiveContentRejected extends Error {},
}));
vi.mock("@/lib/projects/audit.server", () => ({ appendProjectAudit: async () => {} }));

const markDirty = vi.fn(async () => {});
vi.mock("@/lib/publish-queue.server", () => ({ markDirty }));

const { finishPendingMirrors } = await import("@/lib/thesis/finish-mirrors.server");
const { runPublish } = await import("@/lib/publish/build");

const SCOPE = { gender: "male", classYear: "2026", department: "ece" };

function seedProject(thesis: Partial<ProjectDocument>) {
  db.seed("projects", "p1", {
    ...SCOPE,
    name: "ADAS",
    sortOrder: 1,
    team: [],
    tracks: [],
    thesis: { fileName: "book.pdf", r2Key: "staging/thesis/x.pdf", ...thesis },
  });
}

beforeEach(() => {
  db.reset();
  markDirty.mockClear();
});

describe("finishPendingMirrors", () => {
  it("marks the cohort dirty, so the same cron run republishes the card", async () => {
    seedProject({ status: "partial", doi: "10.5281/zenodo.1" });

    const results = await finishPendingMirrors();

    expect(results).toEqual([{ projectId: "p1", kind: "thesis", ok: true }]);
    expect(markDirty).toHaveBeenCalledWith(SCOPE);
  });

  it("does not mark anything dirty when there was no mirror to finish", async () => {
    seedProject({ status: "published", doi: "10.5281/zenodo.1", r2Key: "" });

    expect(await finishPendingMirrors()).toEqual([]);
    expect(markDirty).not.toHaveBeenCalled();
  });
});

/** Minimal R2: remembers what was written so the shard can be read back. */
function fakeR2() {
  const objects = new Map<string, string>();
  const client = {
    async send(cmd: unknown) {
      if (cmd instanceof PutObjectCommand) {
        objects.set(cmd.input.Key!, String(cmd.input.Body));
        return {};
      }
      if (cmd instanceof GetObjectCommand) {
        const body = objects.get(cmd.input.Key!);
        if (body === undefined) throw Object.assign(new Error("missing"), { name: "NoSuchKey" });
        return { Body: { transformToString: async () => body } };
      }
      // The publisher un-publishes a cohort that has lost its last student —
      // see tests/unit/publish-empty-cohort.test.ts. This fixture's project has
      // no student cards, so its scope empties and the shards are deleted.
      if (cmd instanceof DeleteObjectCommand) {
        objects.delete(cmd.input.Key!);
        return {};
      }
      throw new Error("unexpected command");
    },
  } as unknown as S3Client;
  return { client, objects };
}

async function publishAndReadCard(): Promise<ProjectCard> {
  db.seed("departments", "ece", { id: "ece", nameEn: "ECE", genders: ["male", "female"], tracks: [] });
  const { client, objects } = fakeR2();
  await runPublish({ db: db as never, r2: client, bucket: "b" }, [SCOPE as never]);
  return JSON.parse(objects.get("projects/male/2026/ece.json")!)[0] as ProjectCard;
}

describe("the public projection of a document", () => {
  it("keeps a live book on the card while the mirror leg holds its claim", async () => {
    // What a killed function leaves behind: the DOI is minted and citable, and
    // the claim can stand for minutes before it is treated as stale.
    seedProject({ status: "publishing", publishingSince: Date.now(), doi: "10.5281/zenodo.1" });

    const card = await publishAndReadCard();

    expect(card.hasThesis).toBe(true);
    expect(card.docs?.thesis?.doi).toBe("10.5281/zenodo.1");
    // Published-minus-the-mirror is exactly what `partial` means to the reader.
    expect(card.docs?.thesis?.status).toBe("partial");
  });

  it("still shows nothing for a document that was never published", async () => {
    seedProject({ status: "publishing", publishingSince: Date.now() });

    const card = await publishAndReadCard();

    expect(card.hasThesis).toBe(false);
    expect(card.docs).toBeUndefined();
  });

  it("passes a finished mirror's links through", async () => {
    seedProject({
      status: "published",
      doi: "10.5281/zenodo.1",
      archiveUrl: "https://archive.org/details/azhar-eece-2026-adas",
    });

    const card = await publishAndReadCard();

    expect(card.hasThesis).toBe(true);
    expect(card.docs?.thesis?.archiveUrl).toBe("https://archive.org/details/azhar-eece-2026-adas");
  });
});
