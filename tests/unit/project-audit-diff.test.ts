/**
 * diffProject — what the edit-history pane is told changed.
 *
 * The code links used to be diffed as one joined line, so adding a second link
 * and dropping it again wrote two entries that each struck out the project's
 * untouched first link as well. Read back, that says the main repository was
 * replaced twice. These cases are written as what an admin actually did in the
 * editor, and assert the trail says only that.
 */
import { describe, expect, it, vi } from "vitest";
import type { Project } from "@/lib/schema";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: {} }));

const { diffProject } = await import("@/lib/projects/audit.server");

const MAIN = "https://github.com/abdallah-shehawey/V2X-Collision-Avoidance";
const EXTRA = "https://github.com/test.git";

const project = (...repos: { url: string; label?: string }[]): Partial<Project> => ({
  repos,
  repo: repos[0]?.url,
});

describe("diffProject — code links", () => {
  it("records only the link that was added", () => {
    const changes = diffProject(project({ url: MAIN }), project({ url: MAIN }, { url: EXTRA, label: "test" }));
    expect(changes).toEqual([{ field: "Repositories", from: "", to: `added: test: ${EXTRA}` }]);
  });

  it("records only the link that was removed", () => {
    const changes = diffProject(project({ url: MAIN }, { url: EXTRA, label: "test" }), project({ url: MAIN }));
    expect(changes).toEqual([{ field: "Repositories", from: `removed: test: ${EXTRA}`, to: "" }]);
  });

  it("reports one link swapped for another on both sides of the arrow", () => {
    const changes = diffProject(project({ url: MAIN }), project({ url: EXTRA }));
    expect(changes).toEqual([{ field: "Repositories", from: `removed: ${MAIN}`, to: `added: ${EXTRA}` }]);
  });

  it("calls a renamed link a rename, not a removal plus an addition", () => {
    const changes = diffProject(
      project({ url: MAIN, label: "Firmware" }),
      project({ url: MAIN, label: "STM32 firmware" })
    );
    expect(changes).toEqual([
      { field: "Link name", from: `Firmware: ${MAIN}`, to: `STM32 firmware: ${MAIN}` },
    ]);
  });

  it("records a reorder — the first row is the link every card shows", () => {
    const changes = diffProject(project({ url: MAIN }, { url: EXTRA }), project({ url: EXTRA }, { url: MAIN }));
    expect(changes).toEqual([
      { field: "Link order", from: `${MAIN}, ${EXTRA}`, to: `${EXTRA}, ${MAIN}` },
    ]);
  });

  it("says nothing when the same list is saved again", () => {
    const list = project({ url: MAIN }, { url: EXTRA, label: "test" });
    expect(diffProject(list, list)).toEqual([]);
  });

  it("says nothing about links when the edit did not carry them", () => {
    // The update route falls back to the stored value for a field the request
    // omitted, so an absent `repos` is untouched — never cleared.
    expect(diffProject(project({ url: MAIN }), { name: "Renamed" })).toEqual([
      { field: "Name", from: "", to: "Renamed" },
    ]);
  });

  it("reads a project that predates the list through its single `repo`", () => {
    const changes = diffProject({ repo: MAIN }, project({ url: MAIN }, { url: EXTRA, label: "test" }));
    expect(changes).toEqual([{ field: "Repositories", from: "", to: `added: test: ${EXTRA}` }]);
  });
});
