# Feature Spec — Thesis Book Upload & Archiving (EECE-Azhar)

> Hand this file to the coding agent as the task brief. Implement it **phase by phase**;
> the site must be deployable and working at the end of every phase.

---

## 0. Context you need before writing any code

**Stack (current):** vanilla HTML/CSS/JS, Firebase Realtime Database, Cloudflare R2
(images, via `/api/upload`), Vercel serverless functions, Resend for notifications.

**Relevant existing code — read it before you write anything:**
- `portal.js` → `openProjectEditor(project, opts)` — the collaborative graduation-project
  editor. Admin creates projects (`isNew` is admin-only); any team member whose uid is in
  `project.memberUids` may edit. Saves to `/projects/{key}`, appends to `/projectAudit/{key}`.
- `script.js` → `renderProjects()` (GP grid cards), `openProjectDetailModal()` (detail
  overlay), and the profile's **Graduation Project** tab renderer.
- `api/upload.js` → the existing R2 upload function. **Follow its auth and env-var
  patterns exactly.** Do not invent a second style of doing the same thing.
- `database.rules.json` → RTDB security rules.

---

## 1. The architecture, and why it is this way

**Permanent homes:** Zenodo (primary — gives a DOI) and Internet Archive (mirror).
Neither the university nor Vercel ever permanently stores a thesis file.

**R2 is a staging buffer, not storage.** A file lives there for hours at most, then is
deleted. Use the prefix `staging/thesis/` so this is obvious to anyone reading the bucket.

Three constraints force this design. Do not "simplify" past them:

1. **Vercel functions cap request bodies at 4.5 MB.** Theses are 10–60 MB. The browser
   therefore must never POST the file to a function. It uploads *directly to R2* with a
   presigned PUT; the function only ever sees a few hundred bytes of JSON.
2. **Neither Zenodo nor Internet Archive issues short-lived upload credentials.** IA uses
   `authorization: LOW <key>:<secret>`; Zenodo uses an account-wide bearer token. Putting
   either in the browser exposes it permanently. So the push to them happens server-side.
3. **Two destinations need one buffered copy.** Streaming the upload straight through to
   Zenodo would leave nothing to send to IA — the student would have to upload twice, and
   a mid-transfer failure would be unrecoverable. The staged copy is what makes both the
   mirror and the retry possible.

```
Browser              Vercel fn            R2 (staging)        Zenodo / IA
   |                    |                      |                   |
   |-- POST /api/thesis/sign ----->|           |                   |
   |<-- {uploadUrl, r2Key} --------|           |                   |
   |-- PUT file directly (presigned, no size limit) -->|           |
   |-- POST /api/thesis/commit --->|           |                   |
   |                     status="pending", admin notified          |
   |                               |           |                   |
   |         admin approves -> /api/thesis/publish                 |
   |                               |-- GET ----|                   |
   |                               |------ upload to Zenodo ------>| -> DOI
   |                               |------ upload to IA ---------->| -> archiveUrl
   |                     status="published", staging object deleted |
```

---

## 2. Data model

Add one `thesis` object to each `/projects/{key}`. Do not scatter loose fields.

```jsonc
"thesis": {
  "status": "none | uploading | pending | publishing | published | partial | failed",
  "fileName": "Smart_Grid_Monitoring_2026.pdf",   // original name, display only
  "sizeBytes": 14238211,
  "r2Key": "staging/thesis/<uuid>.pdf",           // deleted after publishing
  "doi": "",                                       // Zenodo
  "zenodoUrl": "",
  "zenodoRecordId": "",
  "archiveUrl": "",                                // archive.org/details/<id>
  "archiveIdentifier": "",
  "downloadUrl": "",                               // direct PDF link (prefer Zenodo)
  "license": "CC BY 4.0",
  "uploadedByUid": "",
  "uploadedByName": "",
  "uploadedAt": 0,
  "approvedByUid": "",
  "approvedAt": 0,
  "error": ""                                      // human-readable failure reason
}
```

**Everywhere in the UI, treat a missing `thesis` object exactly like `status: "none"`.**
Never assume it exists. `status: "partial"` means one destination succeeded and the other
did not — the book is live and citable, but the mirror needs a retry.

---

## 3. Size limits

| Rule | Value | Enforced where |
|---|---|---|
| Hard maximum | **100 MB** | client (fast feedback) **and** server (actual enforcement) |
| Soft warning | **30 MB** | client only — non-blocking |
| Minimum | **50 KB** | server — catches empty/truncated files |

Above 30 MB, show an inline note, do not block:
> ⚠️ الملف كبير شوية — لو تقدر تضغطه هيبقى أسهل على زمايلك يحمّلوه.

100 MB is comfortably inside every real limit in the chain (R2 single-PUT allows 5 GB,
Zenodo and IA both accept far more); it exists to stop someone uploading a video, not
because the infrastructure demands it.

---

## 4. Endpoints

All four verify the Firebase ID token from `Authorization: Bearer`. **Never trust a uid
sent in the request body.**

### 4.1 `POST /api/thesis/sign`
- Allow only: admin, or a uid present in `projects/{key}/memberUids`.
- Validate `fileName` ends in `.pdf`; `50 KB ≤ size ≤ 100 MB`.
- `r2Key = "staging/thesis/" + crypto.randomUUID() + ".pdf"` — **never** derive the key
  from the user's filename.
- Return a 10-minute presigned PUT with `ContentType: application/pdf` pinned.
- Rate limit: 5 per uid per 10 minutes.

### 4.2 Client upload
- Use `XMLHttpRequest`, not `fetch`, so `upload.onprogress` gives a real percentage.
  A 40 MB upload on Egyptian mobile data is slow — a spinner with no number is not
  acceptable here.
- Support cancel: abort the XHR, then call `/api/thesis/abort` to delete the R2 object.

### 4.3 `POST /api/thesis/commit`
- Same authorization check as `sign`.
- **Validate by magic bytes:** read the first 5 bytes of the R2 object, require `%PDF-`.
  Fail → delete the object, return 400. Extension is not evidence.
- Re-read the object's true size server-side; the client can lie in `sign`.
- Write `thesis` with `status: "pending"`, notify the admin via the existing Resend setup.

### 4.4 `POST /api/thesis/publish` — **admin only**
This is the approval gate. Nothing leaves for a public archive without a human in the
department approving it — publication is effectively irreversible.

Set `status: "publishing"`, then **Zenodo first, IA second** (if Zenodo succeeds you have
a working DOI even if IA fails):

**Zenodo**
1. `POST /api/deposit/depositions` → returns `links.bucket`
2. `PUT {bucket}/{filename}` — streamed, no size ceiling
3. `PUT .../depositions/{id}` with metadata: `upload_type: "publication"`,
   `publication_type: "thesis"`, title, creators (each team member), description
   (the project abstract), keywords (the project's tracks), `access_right: "open"`,
   `license`, `communities` if the department registers one
4. `POST .../actions/publish` → store `doi`, `zenodoUrl`, `zenodoRecordId`

**Internet Archive**
- `PUT https://s3.us.archive.org/<identifier>/<filename>`
- Headers: `authorization: LOW <IA_ACCESS_KEY>:<IA_SECRET_KEY>`,
  `x-archive-auto-make-bucket: 1`, `x-archive-meta-mediatype: texts`, plus
  `x-archive-meta-*` for title, creator, subject, description, licenseurl, and the DOI
  from step 4 as an external identifier.
- Identifier: `azhar-eece-<classYear>-<slug(projectName)>` — lowercase, ASCII only,
  deterministic, collision-checked before use.
- **Do not wait for IA's derive step.** It takes minutes. Write the URL as soon as the
  PUT returns 2xx; the details page fills itself in.

**Outcomes**
- Both succeed → `status: "published"`, delete the staging object.
- Zenodo only → `status: "partial"`, keep the staging object, admin sees a Retry button.
- Zenodo fails → `status: "failed"`, fill `error`, keep the staging object. Never delete
  a staged file on failure — that is the only copy.

---

## 5. UI

### 5.1 In `openProjectEditor` (portal.js)
A **"Thesis / Project Book"** section, after *GitHub repo*, before *Team*. Five states:

| State | Renders |
|---|---|
| None | Dashed drop-zone: 📕, "Upload the project book (PDF)", Browse button, hint *"Max 100 MB · PDF only · Published to Zenodo (with a DOI) and Internet Archive — not stored on our server."* Plus a license `<select>`: CC BY 4.0 / CC BY-NC 4.0 / CC BY-SA 4.0 / All rights reserved. |
| Uploading | Filename, determinate progress bar with %, Cancel. |
| Pending / publishing | Filename, size, amber chip "Waiting for admin approval" / "Publishing…", Replace button. |
| Published | Filename, green "Published ✓" chip, the DOI, links to Zenodo and archive.org. Replace is admin-only. |
| Partial / failed | Red or amber chip with `error`, Retry button (admin), Replace button. |

**Drag-and-drop must work anywhere on the section**, not just the file picker.

Creating a **new** project as admin: keep the field visible, add
*"You can add the book now or any time later."* Never block project creation on it — the
card usually exists long before the book does.

### 5.2 The nudge
When the editor opens on an **existing** project with no thesis, show a dismissible banner
at the top:

> 📕 **This project has no book yet.** Adding the final report gives it a DOI, makes it
> citable, and preserves it for the students after you.

Scroll the thesis section into view once, on first open only. Store dismissal in
`sessionStorage` keyed by project key — never nag twice in one session.

### 5.3 GP grid card (`renderProjects`)
A 📕 **"Book"** pill in the card footer, cyan, matching the existing track-chip styling.
Opens the DOI link in a new tab (`rel="noopener noreferrer"`) and **must
`stopPropagation`** so it does not also open the detail modal.

Show it only for `published` and `partial`. **Never render anything for a project without
a book** — a "no book" marker on a public grid reads as a shaming badge on students who
haven't finished.

### 5.4 Detail modal (`openProjectDetailModal`)
A **Book** row alongside Supervisor / GitHub repo:
- Published → title, size, DOI, "Read on Zenodo" + "Mirror on Internet Archive" + direct
  PDF download.
- Not published, viewer is a team member or admin → "➕ Add the project book", opening the
  editor scrolled to the thesis section.
- Not published, viewer is a stranger → omit the row entirely.

### 5.5 Admin approvals page
Add **Books awaiting approval**: project name, uploader, size, a preview link (presigned
GET, 15-minute expiry), **Approve & publish** / **Reject**. Reject deletes the staging
object and resets `thesis` to `status: "none"` with the reason in `error`.

---

## 6. Security — all mandatory

1. **No credentials in the frontend.** `R2_*`, `IA_ACCESS_KEY`, `IA_SECRET_KEY`,
   `ZENODO_TOKEN` are server env vars only. Never `NEXT_PUBLIC_*`, never inlined.
2. **Verify the ID token server-side on every endpoint.**
3. **Magic-byte validation** (`%PDF-`), never extension trust.
4. **Randomized object keys.** The user's filename is display metadata only, and must be
   HTML-escaped everywhere it is rendered.
5. **Size cap enforced server-side**, not just client-side.
6. **R2 lifecycle rule on `staging/thesis/`: delete after 7 days.** An abandoned upload
   must not linger or accrue cost. 7 days, not 24 hours — a failed publish keeps its
   staged file, and the admin needs a working week to notice and retry.
7. **Admin approval before anything is published.**
8. Rate-limit `sign` per uid.

### RTDB rules
`projects/$pid/thesis` is **world-readable** (the site is public) and **not client-
writable**. Have the serverless functions write it through the Firebase Admin SDK and deny
client writes to that subtree outright. If the Admin SDK genuinely cannot be wired up,
then at minimum make `status`, `doi`, `zenodoUrl`, `archiveUrl`, `approvedByUid` and
`approvedAt` admin-only — and leave a comment in the rules file stating plainly that this
is the weaker fallback, so nobody later mistakes it for the intended design.

---

## 7. Phases — each ends deployable

| Phase | Deliverable |
|---|---|
| **1** | Data model + rules + read-only UI. Cards and the modal render the book links when `thesis` exists. Seed one record by hand to verify. No upload yet. |
| **2** | `sign` + presigned PUT + `commit`. Editor UI: drag-drop, progress, cancel, warnings. Files land in R2 as `pending`. Nothing is published yet. |
| **3** | Admin approvals list + `/api/thesis/publish` + Zenodo + DOI + staging cleanup. Full happy path live on one destination. |
| **4** | Internet Archive mirror, `partial` state, retry. |
| **5** | Failure polish, replace-book, rate limiting, R2 lifecycle rule. |

---

## 8. Acceptance checklist

- [ ] A 60 MB PDF uploads from a phone on mobile data with a visible % bar.
- [ ] A `.exe` renamed to `.pdf` is rejected at `commit` and its R2 object deleted.
- [ ] A non-member cannot obtain a presigned URL for someone else's project.
- [ ] Nothing is published without an admin pressing Approve.
- [ ] After a successful publish the staging object is gone and the DOI resolves.
- [ ] When IA fails but Zenodo succeeds, status is `partial`, the staged file survives,
      and Retry completes the mirror without a re-upload.
- [ ] A project with no book renders **identically to today** on the public grid — no
      badge, no gap, no layout shift.
- [ ] Closing the editor mid-upload aborts cleanly and orphans nothing.
- [ ] Every value from `thesis` is HTML-escaped where rendered (`fileName`, `error`).
- [ ] `onUploadCompleted`-style callbacks and the full publish flow are tested on a
      preview deployment, not localhost.
