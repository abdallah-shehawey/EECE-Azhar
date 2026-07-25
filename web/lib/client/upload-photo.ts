"use client";

// Orchestrates the client half of the image pipeline (Rewrite-architecture-
// plan.md §5.3): transform -> presign -> PUT -> commit. Shared by the
// portal's create and edit flows — they differ only in `scope`.
import { transformPhoto } from "./image-transform";
import type { PhotoSize } from "@/lib/photo-upload/constants";
import type { User } from "firebase/auth";

export type PhotoUploadScope = { scope: "pending"; pendingId: string } | { scope: "student"; studentId: string };

interface SignUpload {
  size: PhotoSize;
  key: string;
  uploadUrl: string;
}

async function authedJson(user: User, path: string, body: unknown): Promise<Record<string, unknown>> {
  const token = await user.getIdToken();
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json.error as string) || "Photo upload failed");
  return json;
}

export async function uploadPhoto(user: User, file: File, scope: PhotoUploadScope): Promise<void> {
  const { thumb, full } = await transformPhoto(file);
  const blobs: Record<PhotoSize, Blob> = { thumb, full };

  const signed = await authedJson(user, "/api/upload/sign", { ...scope, sizes: ["thumb", "full"] });
  const uploads = signed.uploads as SignUpload[];

  await Promise.all(
    uploads.map((u) =>
      fetch(u.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/webp" }, body: blobs[u.size] }).then(
        (r) => {
          if (!r.ok) throw new Error("Photo upload failed");
        }
      )
    )
  );

  await authedJson(user, "/api/upload/commit", {
    ...scope,
    keys: uploads.map((u) => ({ size: u.size, key: u.key })),
  });
}
