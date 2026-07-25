"use client";

import { useEffect, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/hooks/useAuth";
import { COPY } from "@/lib/copy";
import { r2PhotoUrl } from "@/lib/photo-url";
import { R2_KEYS } from "@/lib/r2-keys";
import { uploadPhoto } from "@/lib/client/upload-photo";
import {
  SubmissionForm,
  emptySubmission,
  validateSubmission,
  type SubmissionFormValue,
} from "@/components/portal/SubmissionForm";
import type { Student } from "@/lib/schema";

type Mode = "loading" | "create" | "claim" | "edit";

interface ClaimCandidate {
  id: string;
  name: string;
  department: string;
  classYear: string;
}

export function PortalView() {
  const { user, profile, loading: authLoading, signIn } = useAuth();
  const [mode, setMode] = useState<Mode>("loading");
  const [studentId, setStudentId] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<ClaimCandidate | null>(null);
  const [value, setValue] = useState<SubmissionFormValue>(emptySubmission("male"));
  const [existingPhotoKey, setExistingPhotoKey] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (authLoading || !user) return;
    const currentUser = user;
    let cancelled = false;

    async function resolve() {
      if (profile?.studentId) {
        const snap = await getDoc(doc(db, "students", profile.studentId));
        if (cancelled) return;
        if (snap.exists()) {
          const s = snap.data() as Student;
          setStudentId(snap.id);
          setExistingPhotoKey(s.photo);
          setValue({
            name: s.name,
            gender: s.gender,
            department: s.department,
            classYear: s.classYear,
            tracks: s.tracks ?? [],
            skills: (s.skills ?? []).join(", "),
            social: s.social ?? {},
            photoFile: null,
          });
          setMode("edit");
          return;
        }
      }

      const q = query(
        collection(db, "students"),
        where("email", "==", currentUser.email),
        where("claimed", "==", false),
        limit(1)
      );
      const snap = await getDocs(q);
      if (cancelled) return;
      if (!snap.empty) {
        const d = snap.docs[0];
        const s = d.data() as Student;
        setCandidate({ id: d.id, name: s.name, department: s.department, classYear: s.classYear });
        setMode("claim");
        return;
      }

      setMode("create");
    }

    void resolve();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, profile]);

  async function handleClaim() {
    if (!user || !candidate) return;
    setBusy(true);
    setError(null);
    try {
      await updateDoc(doc(db, "students", candidate.id), {
        ownerUid: user.uid,
        claimed: true,
        updatedAt: Date.now(),
      });
      await updateDoc(doc(db, "profiles", user.uid), { studentId: candidate.id, updatedAt: Date.now() });
      setStudentId(candidate.id);
      setMode("edit");
    } catch {
      setError(COPY.errors.generic);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSubmit() {
    if (!user) return;
    const invalid = validateSubmission(value);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const pendingRef = doc(collection(db, "pending"));
      await setDoc(pendingRef, {
        type: "student",
        status: "pending",
        submittedByUid: user.uid,
        submittedByEmail: user.email ?? "",
        submittedByName: user.displayName ?? "",
        payload: {
          name: value.name.trim(),
          gender: value.gender,
          department: value.department,
          classYear: value.classYear,
          tracks: value.tracks,
          skills: value.skills.split(",").map((s) => s.trim()).filter(Boolean),
          social: value.social,
        },
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });

      if (value.photoFile) {
        await uploadPhoto(user, value.photoFile, { scope: "pending", pendingId: pendingRef.id });
      }

      await fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "submission", name: user.displayName ?? user.email, kind: "profile" }),
      }).catch(() => {});

      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : COPY.portal.retryAfterQuotaError);
    } finally {
      setBusy(false);
    }
  }

  async function handleEditSubmit() {
    if (!user || !studentId) return;
    const invalid = validateSubmission(value);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (value.photoFile) {
        await uploadPhoto(user, value.photoFile, { scope: "student", studentId });
      }
      await updateDoc(doc(db, "students", studentId), {
        name: value.name.trim(),
        tracks: value.tracks,
        skills: value.skills.split(",").map((s) => s.trim()).filter(Boolean),
        social: value.social,
        ...(value.photoFile ? { photo: R2_KEYS.imgThumb(studentId) } : {}),
        updatedAt: Date.now(),
      });
      await fetch("/api/publish/mark-dirty", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ gender: value.gender, classYear: value.classYear, department: value.department }),
      }).catch(() => {});
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : COPY.errors.generic);
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) return <Centered>{COPY.yearbook.empty.loading}</Centered>;

  if (!user) {
    return (
      <Centered>
        <p className="mb-4 text-sm text-zinc-400">{COPY.portal.signedOut}</p>
        <button
          type="button"
          onClick={() => void signIn()}
          className="rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-medium text-zinc-950 hover:bg-cyan-400"
        >
          Sign in
        </button>
      </Centered>
    );
  }

  if (mode === "loading") return <Centered>{COPY.yearbook.empty.loading}</Centered>;

  if (done) {
    return (
      <Centered>
        <p className="text-sm text-zinc-300">
          {mode === "create" ? COPY.portal.afterSubmit : "Saved."}
        </p>
      </Centered>
    );
  }

  if (mode === "claim" && candidate) {
    return (
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-6 px-6 py-16">
        <h1 className="text-xl font-semibold text-zinc-50">{COPY.portal.claimHeading}</h1>
        <p className="text-sm text-zinc-400">
          {COPY.portal.claimBody(candidate.name, candidate.department, candidate.classYear)}
        </p>
        {error && <p className="text-xs text-red-400">{error}</p>}
        <div className="flex gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleClaim()}
            className="rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-medium text-zinc-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            Claim it
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setMode("create")}
            className="rounded-lg border border-zinc-700 px-5 py-2.5 text-sm text-zinc-300 hover:border-zinc-600"
          >
            That&apos;s not me
          </button>
        </div>
      </main>
    );
  }

  const isEdit = mode === "edit";
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-6 px-6 py-16">
      <h1 className="text-xl font-semibold text-zinc-50">{isEdit ? COPY.portal.editHeading : COPY.portal.createHeading}</h1>

      <SubmissionForm
        value={value}
        onChange={setValue}
        lockGender={isEdit}
        photoPreviewUrl={existingPhotoKey ? r2PhotoUrl(existingPhotoKey) : null}
      />

      {error && <p className="text-xs text-red-400">{error}</p>}

      <button
        type="button"
        disabled={busy}
        onClick={() => void (isEdit ? handleEditSubmit() : handleCreateSubmit())}
        className="w-fit rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-medium text-zinc-950 hover:bg-cyan-400 disabled:opacity-50"
      >
        {isEdit ? COPY.portal.submitEdit : COPY.portal.submitNew}
      </button>
    </main>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-6 py-16 text-center">
      {children}
    </main>
  );
}
