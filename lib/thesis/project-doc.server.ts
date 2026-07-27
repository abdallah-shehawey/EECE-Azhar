import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import { adminDb } from "@/lib/firebase/admin";
import type { Project, ProjectAuditAction, ProjectDocument } from "@/lib/schema";
import type { ThesisKind } from "./constants";

export async function getProject(projectId: string): Promise<(Project & { id: string }) | null> {
  const snap = await adminDb.collection("projects").doc(projectId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() as Project) };
}

/** Merge into projects/{id}.{kind} via dot-path update — never a full-document
 * set, so a concurrent step (e.g. the IA mirror landing while a status flip
 * is in flight) can't silently wipe fields it didn't touch. */
export async function patchProjectDoc(
  projectId: string,
  kind: ThesisKind,
  patch: Partial<ProjectDocument>
): Promise<void> {
  const updates: Record<string, unknown> = { updatedAt: Date.now() };
  for (const [k, v] of Object.entries(patch)) updates[`${kind}.${k}`] = v;
  await adminDb.collection("projects").doc(projectId).update(updates);
}

/** A fresh upload replaces the whole {kind} map — a stale DOI or error from
 * a previous attempt must not survive into the new one. */
export async function setProjectDoc(projectId: string, kind: ThesisKind, doc: ProjectDocument): Promise<void> {
  await adminDb
    .collection("projects")
    .doc(projectId)
    .update({ [kind]: doc, updatedAt: Date.now() });
}

/** Drop the {kind} map entirely — the project goes back to never having had
 * that document. Deleting the field rather than blanking it is what lets the
 * "Proposal or presentation" slot offer that kind again: an empty map with a
 * leftover `error` still reads as a document the team once had. */
export async function deleteProjectDoc(projectId: string, kind: ThesisKind): Promise<void> {
  await adminDb
    .collection("projects")
    .doc(projectId)
    .update({ [kind]: FieldValue.delete(), updatedAt: Date.now() });
}

/** Failures here must never fail the caller's operation — the work is
 * already done and the log is secondary. */
export async function appendProjectAudit(
  projectId: string,
  entry: { uid: string; action: ProjectAuditAction; from?: Record<string, unknown>; to?: Record<string, unknown> }
): Promise<void> {
  try {
    await adminDb
      .collection("projectAudit")
      .doc(projectId)
      .collection("entries")
      .add({ at: Date.now(), ...entry });
  } catch (e) {
    console.warn("Audit write failed:", e instanceof Error ? e.message : e);
  }
}
