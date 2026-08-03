/**
 * The rate-limit sweep — the stand-in for a Firestore TTL policy this project's
 * plan does not allow (see lib/rate-limit-sweep.server.ts for the 403).
 * Without it, `rateLimits` grows one document per IP that ever touched the
 * contact form and never shrinks.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFieldValue, FakeFirestore } from "./fake-firestore";

const db = new FakeFirestore();

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: db,
  getAdminAuth: async () => {
    throw new Error("not used in these tests");
  },
}));
vi.mock("firebase-admin/firestore", () => ({ FieldValue: FakeFieldValue }));

const { sweepExpiredRateLimits } = await import("@/lib/rate-limit-sweep.server");

const NOW = 1_800_000_000_000;

function seedWindow(id: string, expiresAt: Date) {
  db.seed("rateLimits", id, { start: NOW, count: 1, expiresAt });
}

const remaining = async () => (await db.collection("rateLimits").get()).size;

beforeEach(() => db.reset());

describe("sweepExpiredRateLimits", () => {
  it("deletes windows whose expiry has passed", async () => {
    seedWindow("a", new Date(NOW - 60_000));
    seedWindow("b", new Date(NOW - 1));
    const deleted = await sweepExpiredRateLimits(NOW);
    expect(deleted).toBe(2);
    expect(await remaining()).toBe(0);
  });

  it("leaves a window that is still enforcing its limit", async () => {
    seedWindow("live", new Date(NOW + 60_000));
    const deleted = await sweepExpiredRateLimits(NOW);
    expect(deleted).toBe(0);
    expect(await remaining()).toBe(1);
  });

  it("keeps the live ones and drops only the dead ones", async () => {
    seedWindow("dead-1", new Date(NOW - 10));
    seedWindow("live-1", new Date(NOW + 10));
    seedWindow("dead-2", new Date(NOW - 999));
    seedWindow("live-2", new Date(NOW + 999));
    expect(await sweepExpiredRateLimits(NOW)).toBe(2);
    const left = await db.collection("rateLimits").get();
    expect(left.docs.map((d) => d.id).sort()).toEqual(["live-1", "live-2"]);
  });

  it("does nothing, and throws nothing, on an empty collection", async () => {
    expect(await sweepExpiredRateLimits(NOW)).toBe(0);
  });

  it("drains a backlog bigger than one batch", async () => {
    for (let i = 0; i < 950; i++) seedWindow(`old-${i}`, new Date(NOW - 1000));
    const deleted = await sweepExpiredRateLimits(NOW);
    expect(deleted).toBe(950);
    expect(await remaining()).toBe(0);
  });
});
