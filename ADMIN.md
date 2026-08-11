# Running the site

Everything an admin needs that isn't a button on the site itself: making
someone an admin, fixing an account that won't link, and publishing after a
change.

---

## 1. Who counts as an admin

There are exactly two ways, and both are checked everywhere (`firestore.rules`
`isAdmin()`, `lib/auth/require-admin.server.ts`). They must never disagree.

| | Where it lives | Who it's for |
|---|---|---|
| **Owner email** | hardcoded — `firestore.rules` + `ADMIN_EMAILS` env var | the one permanent owner account |
| **`isAdmin` flag** | `profiles/{uid}.isAdmin == true` in Firestore | everyone else you promote |

The owner email is deliberately hardcoded so a database mistake can never lock
you out of your own site. Don't add more people that way — use the flag.

---

## 2. Making a registered user an admin

They must have **signed in at least once** first. Signing in is what creates
their `uid`; there is nothing to promote before that.

### Step 1 — find their uid

Firebase Console → **Authentication** → **Users** → search their email → copy
the **User UID** column.

Or from the terminal:

```bash
npm run doctor        # lists every account, its email, and whether it's linked
```

### Step 2 — set the flag

Firebase Console → **Firestore Database** → `profiles` collection →
open the document whose **ID is that uid**.

- **If the document exists**: add a field
  - Field: `isAdmin`
  - Type: `boolean`
  - Value: `true`

- **If the document does not exist** (they signed in but never made a page):
  create a document with the **Document ID set to their uid**, and these fields:

  | Field | Type | Value |
  |---|---|---|
  | `uid` | string | their uid (same as the document ID) |
  | `isAdmin` | boolean | `true` |
  | `createdAt` | number | any timestamp, e.g. `1785000000000` |
  | `updatedAt` | number | same |

  `studentId` is optional — an admin doesn't need a yearbook card.

### Step 3 — they sign out and back in

The site reads `isAdmin` when auth resolves (`portal.js`,
`onAuthStateChanged`). Until they re-authenticate they'll still see the site as
a normal user.

### Why you can't do this from the site

`firestore.rules` pins it:

```
allow create: if signedIn() && uid == request.auth.uid &&
  request.resource.data.get('isAdmin', false) == false;
allow update: if isAdmin() || (
  signedIn() && uid == request.auth.uid &&
  onlyChanges(['studentId', 'updatedAt'])
);
```

A user creating their own profile **cannot** set `isAdmin`, and when editing
their own profile they may only touch `studentId`. So promotion is a Console
action (or an admin acting through the Admin SDK) on purpose — otherwise
anyone could make themselves an admin.

### Removing an admin

Set `isAdmin` to `false`, or delete the field. Same sign-out/in to take effect.

---

## 3. What an admin can do that a student can't

| Action | Student | Admin |
|---|---|---|
| Edit their own page | ✅ | ✅ |
| Edit **their own project** (they're on the team) | ✅ | ✅ |
| Edit **anyone's** project | ❌ | ✅ |
| Create a project | ❌ | ✅ |
| Delete a project or a student card | ❌ | ✅ |
| Change a project's campus / department / class year | ❌ | ✅ |
| Approve or reject a submission | ❌ | ✅ |
| See a project's **Edit history** | ❌ | ✅ |
| Upload / replace / remove their project's documents | ✅ | ✅ |

A student edits **only** the project whose team they're on. That boundary is
enforced in three places at once — `firestore.rules` (`request.auth.uid in
resource.data.memberUids`), the API route (`requireProjectMember`), and the UI
(which only draws the button when the same condition holds). The UI check is
cosmetic; the other two are the real ones.

---

## 4. "I signed in but I can't edit my project"

Run this first — it explains almost every case:

```bash
npm run doctor
```

The chain that has to hold, in order:

1. There is a **card** for them in `students`.
2. That card's `email` is **exactly** the Gmail they sign in with.
3. They have **signed in at least once** since the card was created.
4. The card's `ownerUid` is their uid, `claimed: true` — this happens
   automatically on sign-in.
5. Their project's `team[]` contains their card's id, and it's in
   `memberStudentIds`.
6. Their uid is in the project's `memberUids` — `/api/projects/sync-membership`
   does this on every sign-in, then republishes that cohort's shard on the
   spot so the button appears the same second (see §5).

Common failures and the fix:

- **No account in Authentication.** They never actually completed sign-in.
  Most often the Google popup was blocked (Facebook/Instagram in-app browsers
  do this) — the site now falls back to a full-page redirect, so have them try
  again. Nothing to fix in the data.
- **Card email is a typo, or they use a different Gmail.** Edit the card's
  email to the address they actually sign in with. It links on their next
  visit.
- **They signed in before their card existed.** The claim only runs at
  sign-in. They just need to open the site once more.
- **Two cards share one email.** The claim takes whichever it finds first.
  Clear the email from the duplicate.
- **Card has no email at all.** Nobody can ever claim it. Add their Gmail.

---

## 5. Publishing

The public site does **not** read Firestore. It reads static JSON on R2, and
that projection is only rebuilt when something publishes it.

```bash
npm run publish:all     # rebuild every cohort's shards + the manifest
npm run rules:publish   # push firestore.rules — rules are NOT live until this runs
npm run deploy:indexes  # push firestore.indexes.json
```

Two things publish inline instead of waiting for the cron:

- an admin's own add/edit, so their change appears immediately;
- a student's **first sign-in that links them to their project**
  (`/api/projects/sync-membership`). This one is not cosmetic. The public site
  decides whether to draw "Edit project" from `memberUids` **in the shard**, so
  a membership stamp that only reached Firestore used to leave the student
  looking at their own project with no way in until the cron next ran — up to
  a day. It fires at most once per account.

Everything else waits for the cron (once a day on Hobby) — or for
`publish:all`.

Even so, a student's rights never *depend* on the shard being current: the
site also trusts `window.__myProjectId`, which is their own card's project id
read live from Firestore at sign-in (`portal.js`) and confirmed by
sync-membership. `script.js`'s `viewerCanEditProject()` accepts either signal.
The server-side gates (`firestore.rules`, `requireProjectMember`) are
unchanged and remain the real boundary.

**Run `npm run publish:all` after any change to `lib/publish/build.ts`**, or
the shards keep the old shape and the site keeps rendering the old fields.

---

## 6. Deleting, and undoing a delete

Deletions are recoverable for **60 days**. Every one of them copies the
documents into `trash` before removing them, is capped at 6 per 10 minutes, and
sends an email naming what went and who did it.

```bash
npm run trash                     # what is recoverable
npm run trash -- --show=<id>      # the full contents of one entry
npm run trash -- --restore=<id>   # put it back, then: npm run publish:all
```

The recovery id is in the deletion email and in the API response. Restoring a
student card does **not** put them back on the project teams they were removed
from — re-add them in the project editor.

Backups, the restore drill, and what to do if the database is ever wiped are in
[SECURITY.md](SECURITY.md). Take one by hand with `npm run backup` before any
migration.

---

## 6. Health check

```bash
npm run doctor
```

Read-only. Reports, worst first:

- **BROKEN** — someone is actually stuck right now.
- **WARN** — a card or account that can never link as things stand.
- **INFO** — a card correctly waiting for someone who hasn't signed in yet.

Every finding names the fix.
