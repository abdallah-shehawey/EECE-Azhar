# Integration & deployment notes

Everything the code above needs that lives *outside* these files.

> **The live code is `api/` and `/thesis-upload.js` at the repo root.** The `.js`
> files in this folder are copies kept in sync for reading alongside the spec —
> nothing imports them, and Vercel never sees them. Edit the real ones.
>
> **What shipped differs from the spec below in three places, on purpose:**
>
> - Two document kinds, not one. Every endpoint takes `kind: "thesis" |
>   "proposal"` and writes `projects/$pid/{kind}`; the proposal is optional and
>   so, in the end, is the book — nothing blocks a project save on either.
> - No licence picker. Everything is CC BY 4.0; the field was one more decision
>   to make in a form nobody wanted to be in.
> - The rules protect the subtree with `.validate`, not `.write: false`. See §5.

---

## 1. Dependencies

```bash
npm i @aws-sdk/s3-request-presigner firebase-admin
```

`@aws-sdk/client-s3` is already in `package.json`. The presigner is a separate
package — it is what turns a `PutObjectCommand` into a URL the browser can PUT to.

`firebase-admin` is new, and it is unavoidable. The spec requires
`projects/*/thesis` to be non-writable by clients; enforcing that means the rules
deny client writes and something privileged does the writing. Without it, any
signed-in student could set their own book's status to `published` and skip the
admin entirely.

---

## 2. `vercel.json`

The existing config caps functions at 30s. Streaming ~100 MB to Zenodo needs more
headroom than that.

```json
{
  "functions": {
    "api/*.js": { "maxDuration": 60 }
  },
  "rewrites": [
    { "source": "/((?!api/|.*\\.[a-zA-Z0-9]+$).*)", "destination": "/index.html" }
  ]
}
```

60s is the Hobby-plan ceiling. Two things keep us inside it: the endpoints are
flat files (`api/thesis-sign.js`, not `api/thesis/sign.js`) so the existing
`api/*.js` glob still matches them, and **publish handles one destination per
call** — Zenodo and archive.org are separate invocations, never both in one.

Files under `api/_lib/` are ignored by Vercel's router because of the leading
underscore, so they stay shared modules rather than becoming public endpoints.

> **If 100 MB books time out anyway:** that is the honest signal that a serverless
> function has stopped being the right tool, and the publish step should move to a
> small always-on worker (Render / Fly.io free tier) that polls for `pending`
> theses. Nothing else in the design changes — same R2 staging, same database
> shape. Don't pre-build this; wait until a real file actually fails.

---

## 3. Environment variables (Vercel → Settings → Environment Variables)

Already present:
```
CLOUDFLARE_ACCOUNT_ID
R2_ACCESS_KEY_ID
R2_SECRET_ACCESS_KEY
R2_BUCKET_NAME
```

New:
```
FIREBASE_PROJECT_ID
FIREBASE_CLIENT_EMAIL
FIREBASE_PRIVATE_KEY          # paste the whole PEM; \n escapes are handled
FIREBASE_DATABASE_URL         # https://<project>-default-rtdb.firebaseio.com
ZENODO_TOKEN                  # scopes: deposit:write, deposit:actions
ZENODO_SANDBOX                # "1" while testing — see §7
ZENODO_COMMUNITY              # optional, if the department registers one
IA_ACCESS_KEY                 # https://archive.org/account/s3.php
IA_SECRET_KEY
```

None of these are `NEXT_PUBLIC_*` and none may ever be. The Firebase *web* API
key inside `_lib/auth.js` is a different thing — it is public by design and
already ships in `portal.js`.

---

## 4. R2 bucket setup

Add a lifecycle rule on the bucket:

| Prefix | Action |
|---|---|
| `staging/thesis/` | Delete after **7 days** |

7 days, not 24 hours. A failed publish deliberately keeps its staged file so the
admin can retry without making the student re-upload — a one-day window would
delete the only copy over a weekend.

CORS on the bucket must allow the presigned PUT from the site's origin.
Cloudflare dashboard → R2 → the bucket → **Settings** → **CORS Policy** → Edit:

```json
[{
  "AllowedOrigins": [
    "https://eece-azhar.vercel.app",
    "https://eece57-azhar.vercel.app",
    "https://eece-azhar-*.vercel.app",
    "http://localhost:8080"
  ],
  "AllowedMethods": ["PUT", "GET"],
  "AllowedHeaders": ["content-type"],
  "ExposeHeaders": ["etag"],
  "MaxAgeSeconds": 3600
}]
```

Both `.vercel.app` aliases, not one: the project answers on both, and a student
who happens to be on the alias you left out gets a failure that looks nothing
like a CORS problem. The third entry covers branch previews (one `*` per origin
is the most S3-style CORS allows).

Without this the browser's PUT fails on preflight and the error looks like a
network fault, which is a miserable thing to debug. Nothing else on the site
needs bucket CORS — profile images go through `/api/upload` server-side — so
this is the one feature that exposes a missing policy.

Verify it from a shell — no browser, no sign-in needed. Ask R2 for a preflight
the way the browser would, against any URL on the bucket:

```bash
curl -sI -X OPTIONS "https://<bucket>.<account>.r2.cloudflarestorage.com/x" \
  -H "Origin: https://eece-azhar.vercel.app" \
  -H "Access-Control-Request-Method: PUT"
```

`403` with no `access-control-allow-origin` in the response = no policy, uploads
are dead. A `2xx` echoing the origin back = the browser will be allowed through.

**A near-miss worth knowing about: SDK checksums.** From `@aws-sdk/client-s3`
3.729 on, flexible checksums are computed by default, and on a *presigned*
PutObject there is no body to hash — the SDK signs the CRC32 of zero bytes into
the URL (`x-amz-checksum-crc32=AAAAAA==`). R2 currently ignores it: a real 7 MB
PUT against such a URL was measured returning 200. So this was **not** what broke
the first upload attempt, and reading it as the cause would have sent you down
the wrong hole. `api/_lib/r2.js` still pins `requestChecksumCalculation` and
`responseChecksumValidation` to `WHEN_REQUIRED` — Cloudflare's own advice, and
cheap insurance against the day R2 starts enforcing what we sign. Don't drop
them, but don't blame them either.

---

## 5. `database.rules.json`

**`.write: false` on the child does nothing here — that was a bug, and it is
worth understanding rather than copying.** RTDB write rules *cascade*: `$pid`
already grants `.write` to the admin and to any team member, and no deeper rule
can revoke a grant made above it. A student could have written
`projects/x/thesis/status = "published"` with an invented DOI and walked straight
past the approval gate.

`.validate` is the rule type that does **not** cascade — every validate rule in
the written tree has to pass — so that is what guards the subtree. The Admin SDK
bypasses rules entirely, so a condition no client can satisfy costs the server
nothing:

```jsonc
"projects": {
  "$pid": {
    // ... existing rules ...

    // Blocks the DELETE case: a member may rewrite their project, but not drop
    // the documents on the way past. (portal.js also saves with update(), not
    // set(), and omits both subtrees entirely.)
    ".validate": "newData.hasChildren(['category','team']) && (auth.token.email === ADMIN || !data.child('thesis').exists() || newData.child('thesis').exists()) && ...",

    // Blocks the FORGE case. World-readable, written only by the endpoints.
    // Phrased as "admin, OR every field that matters is unchanged" rather than
    // a flat "admin only": if Firebase ever evaluates this node on a patch that
    // merely carries the subtree through untouched, a flat rule would block
    // members from saving their project at all.
    "thesis":   { ".read": true, ".validate": "auth.token.email === ADMIN || (status, doi, zenodoUrl, archiveUrl, downloadUrl, r2Key, approvedByUid all === their current values)" },
    "proposal": { ".read": true, ".validate": "…same…" }
  }
},

// Rate-limit counters. Server-only; nothing should read or write these from
// the client, and exposing them would let a caller see their own remaining
// quota, which is a small hint they don't need.
"serverMeta": {
  ".read": false,
  ".write": false
}
```

Verify the admin path in `_lib/auth.js` matches whatever the existing rules use.
The code assumes `admins/{uid} === true`; if the project keys admins some other
way, fix it in `isAdmin()` only — every endpoint calls that one function.

---

## 6. Wiring into the existing files

**`index.html`** — load before `portal.js`:
```html
<script src="thesis-upload.js"></script>
```

**`portal.js` → `openProjectEditor`** — inside the editor markup, between the
GitHub repo input and the Team label:
```js
${window.Thesis ? window.Thesis.nudgeHtml(project) : ""}
${window.Thesis ? window.Thesis.renderSection(project, { isAdmin }) : ""}
```
then after `document.body.appendChild(overlay)`:
```js
const thCtx = { projectKey: project._key, onSaved: () => window.fetchFirebaseData?.() };
window.Thesis?.bindSection(overlay, thCtx);
window.Thesis?.bindNudge(overlay, project._key || "");
```
and inside the existing `close()`, before `overlay.remove()`:
```js
if (thCtx.abortAll) thCtx.abortAll();   // don't leave an XHR running into a dead UI
```

**`script.js` → `renderProjects`** — in the card footer:
```js
${window.Thesis ? window.Thesis.cardBadge(project) : ""}
```
The chip is an `<a>` inside a clickable card, so the card's click handler must
ignore it or every "read the book" click also opens the detail modal:
```js
if (e.target.closest("[data-book]")) return;   // add at the top of the card handler
```

**`script.js` → `openProjectDetailModal`** — in the same block as Supervisor /
GitHub repo:
```js
${window.Thesis ? window.Thesis.detailRow(project, { canEdit }) : ""}
```
reusing the `canEdit` this function already computes.

**Approvals page** — for each project whose `thesis.status` is `pending`:
`POST /api/thesis-preview` for a 15-minute read link, then
`POST /api/thesis-publish {target:"zenodo"}`, then
`POST /api/thesis-publish {target:"ia"}`, or `POST /api/thesis-reject`.

---

## 7. Testing order — read this before touching production

1. **`ZENODO_SANDBOX=1` first.** A published Zenodo record **cannot be deleted**
   — only superseded by a new version. Every test record you publish to
   production Zenodo sits in the department's list permanently.
2. **archive.org items are nearly as permanent.** Removal is a support request,
   not an API call. Test with an obviously-disposable identifier first.
3. **Test on a preview deployment, not localhost.** The presigned PUT works
   locally, but the origin won't match the bucket's CORS list and the notify
   callback can't reach your machine.
4. Upload a real 40–60 MB scanned thesis, on a phone, on mobile data. That is
   the actual use case and it is where progress reporting and timeouts show up.

---

## 8. Deliberate design decisions worth not "fixing" later

- **Zenodo before archive.org.** Zenodo mints the DOI, and the IA item embeds it
  as a cross-reference. Reversed, the mirror points at nothing.
- **The staged file survives failure.** It is the only copy. Deleting on error
  would force the student to upload 60 MB again — the worst outcome this feature
  has, and the easiest one to cause by "cleaning up" in a catch block.
- **`partial` is a real state, not a failure.** Zenodo succeeded, IA didn't: the
  book is live and citable, the mirror needs one retry click. Collapsing it into
  `failed` would make an admin re-do work that already succeeded.
- **One destination per invocation.** Retryability and the 60s ceiling, both.
- **No public "no book" indicator.** A badge for absence turns the projects grid
  into a leaderboard of who hasn't finished.
