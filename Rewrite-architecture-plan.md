# Rewrite Plan — Next.js + Firestore + Static Index

> Starts **after** `FACULTY_SCOPE_SPEC.md` phases 1–2 have shipped on the current
> vanilla-JS + RTDB site. Those two phases produce clean, canonical data. This plan
> transports that data to a new stack and rebuilds the UI on top of it.
>
> Read §1 before writing any code. It is a budget, not an introduction, and most of the
> decisions in this document exist only because of it.

---

## 0. Why a rewrite at all

Two reasons, both structural rather than aesthetic:

1. **The current read path cannot scale.** Every page load downloads all of `/students`
   and `/projects`. At 5,000 students that is ~5 MB per visit, against RTDB Spark's
   10 GB/month — about 2,000 page loads before the database starts refusing reads. Spark
   also caps simultaneous connections at 100, permanently, and rejects the 101st browser
   tab. Neither limit can be tuned away; both are properties of the architecture.
2. **The old key schema encoded sort order and names into document ids.** Renaming a
   student meant rewriting a key that other records referenced. Fixing that requires a
   migration regardless, which is what made a full rewrite defensible rather than
   indulgent.

Everything else — Next.js, routes, SSR — is downstream of those two.

---

## 1. The budget — hard constraints, verified July 2026

Free-tier allowances the finished system must live inside:

| Service | Allowance | What consumes it |
|---|---|---|
| **Cloudflare R2** | 10 GB storage · 1 M Class A (writes) · 10 M Class B (reads) / month · **egress always free** | Photos, index shards, manifest |
| **Firestore** | 50 K reads · 20 K writes · 20 K deletes per day · 1 GiB stored · 10 GiB egress/month | Profile opens, submissions, admin actions |
| **Vercel Hobby** | 100 GB bandwidth · 1 M edge requests · 1 M function invocations · 4 CPU-hours · 100 build minutes / month | App bundle, SSR/ISR pages, API routes |
| **Firebase Auth** | 50 K monthly active users (email + social) | Sign-in |

Two properties of these limits shape the design:

- **Egress from R2 is free and unmetered.** Everything that can be served from R2 must be.
  This is the single most important fact in the document.
- **Vercel Hobby has no overage — it pauses the project instead of billing.** There is no
  surprise invoice, and also no graceful degradation. Hitting a cap is downtime.

### 1.1 Where the system actually breaks

Running the numbers at 5,000 students with the architecture below:

| Meter | Capacity | Binding at |
|---|---|---|
| Vercel edge requests | 1 M / month ÷ ~8 per load | **~125 K page loads / month** ← first wall |
| R2 Class B | 10 M / month ÷ ~35 per load | ~285 K page loads / month |
| R2 storage | 10 GB | ~30 K students' photos |
| Firestore reads | 50 K / day | 50 K profile opens / day |
| Firestore storage | 1 GiB ÷ ~3 KB per profile | ~350 K students |

125 K page loads a month across 5,000 students is 25 visits per student per month. The free
tier is not the constraint at this size — **a bug is**. See §1.2.

### 1.1b Concurrency — the thing this architecture actually fixes

The current site's hardest ceiling is RTDB Spark's **100 simultaneous connections**. Tab
number 101 is refused. That is a per-database limit and it cannot be raised.

After this rewrite that ceiling does not exist, because **the 95% path touches no database
at all**. The home page, the yearbook, the filter, the search and the project grid are
static files served from R2 and Vercel's CDN. Ten thousand people opening the site in the
same second is ten thousand CDN hits — the same operation a CDN performs billions of times
a day. There is no connection pool, no query, and nothing to exhaust but the monthly
operation counts in §1.1, which are per-month totals and completely indifferent to how
those requests are distributed in time.

Concurrency therefore stops being an architectural problem and becomes a budget one. The
places where simultaneity still matters are all on the *write* path:

| Event | Pressure | Handled by |
|---|---|---|
| Everyone signs up at once | Firestore writes (20 K/day) + republish storms | §5.5 batched publishing |
| Everyone uploads a photo at once | Vercel CPU-hours (4/month) | §5.3 client-side transform |
| Everyone opens a profile at once | Firestore reads (50 K/day) | ISR — the second viewer of a profile costs zero |
| A single profile goes viral | ISR cache stampede | Next.js dedupes concurrent misses |

The rest of this document's write-path design exists to keep those four rows true.

### 1.2 Four invariants the agent must not violate

These are the rules that keep the numbers above true. Each one is checkable, and §8
describes the check.

1. **No Firestore access in any code path that runs before a user opens a specific
   profile or project.** The home page, the yearbook grid, the filter, the search and the
   project grid must all render from static R2 JSON. One stray `getDocs()` on the student
   collection turns a 1-read page into a 5,000-read page and exhausts a day's quota in
   about ten loads.
2. **Vercel serves the app bundle and nothing else.** No images, no JSON data, no media
   through Vercel. All of it comes from R2 on its own origin.
3. **Every uploaded image passes through the transform pipeline** — WebP, two generated
   sizes, hard byte cap (§5.3). Photo size is the only number in the whole budget that is
   under your direct control: 5,000 photos at 150 KB is 750 MB; at 1.5 MB it is 7.5 GB and
   the storage tier is gone.
4. **Thesis books never live in R2.** R2 is a 7-day staging buffer; the permanent homes
   are Zenodo and Internet Archive (see `THESIS_UPLOAD_SPEC.md`). 5,000 × 60 MB would be
   300 GB and would end the free tier on its own.

---

## 2. Stack

| Layer | Choice | Note |
|---|---|---|
| Framework | Next.js (App Router), TypeScript | |
| Hosting | Vercel Hobby | Non-commercial only — no ads, no payments, ever |
| Database | Cloud Firestore | Replaces RTDB. No connection cap; per-document reads; `count()` aggregations |
| Auth | Firebase Auth (Google) | Unchanged from today |
| Object storage | Cloudflare R2 | Photos, manifest, index shards, thesis staging |
| Archiving | Zenodo (DOI) + Internet Archive | Per `THESIS_UPLOAD_SPEC.md` |
| Styling | Tailwind | |
| E2E | Playwright against system Chrome | Same setup as the existing `verify` skill |

**Vercel Hobby is restricted to non-commercial use**, and Vercel defines that broadly —
including a paid freelancer writing the code. A university yearbook with no ads and no
payments is fine. If that ever changes, the plan changes.

---

## 3. Rendering strategy

The split below is what keeps Vercel's meters low while still producing per-page link
previews, which is how this site actually spreads.

| Route | Strategy | Cost per view |
|---|---|---|
| `/` | Static | 0 functions, 0 DB |
| `/yearbook/[gender]` | Static shell + client-fetched shards from R2 | 0 functions, 0 DB |
| `/projects/[gender]` | Static shell + client-fetched shards from R2 | 0 functions, 0 DB |
| `/profile/[id]` | **ISR**, `revalidate: 3600` | 1 function + 1 Firestore read on cache miss; **0 on hit** |
| `/project/[id]` | **ISR**, `revalidate: 3600` | same |
| `/api/*` | Route handlers | Admin and submission actions only |

Grid and filter pages are static because they are 95% of traffic and must cost nothing.
Detail pages are ISR because they need real `<title>` and OG tags per person and per
project — and because ISR means the second visitor to a popular profile costs zero reads
rather than one.

Filter state lives entirely in the query string (`?dept=ece,cse&year=2026,2025`), so it is
shareable and requires no server render.

---

## 4. Firestore data model

```
students/{autoId}          full profile record
departments/{deptId}       the id IS the department slug (ece, cse, …) — see §3.2 of the scope spec
projects/{autoId}
profiles/{uid}             account → student link, claim state
pending/{autoId}           submissions awaiting admin approval
projectAudit/{pid}/entries/{autoId}
```

### 4.1 Document ids carry no meaning

`students`, `projects`, `profiles` and `pending` use opaque auto-ids. Sort order is a
field (`sortOrder: number`). Names are a field. Nothing about a record's identity may be
derivable from its id.

This is the specific mistake the old schema made and the reason this rewrite exists. Do
not reintroduce it in a new form — not "readable" ids, not composite ids, not
`{year}_{dept}_{name}`.

`departments` is the deliberate exception: its id *is* its slug, because that slug is a
stable foreign key that thousands of records store, and §3.4 of the scope spec makes it
immutable.

### 4.2 URLs

`/profile/{id}` and `/profile/{id}/{slug}` both resolve; the slug segment is decorative
and ignored when reading, so it can change freely with the person's name. Canonical URL
includes the slug for SEO.

This avoids needing unique-slug enforcement, which Firestore has no native support for and
which would otherwise require a second `slugs/` collection and a transaction on every
name change.

### 4.3 Required indexes

Declare them in `firestore.indexes.json` and deploy with the rules — not by clicking the
error link in the console, which produces indexes nobody can reproduce. Compound indexes
needed: `(gender, classYear, department, sortOrder)` on `students`, and the same on
`projects`. These serve the publish pipeline, not the public read path.

---

## 5. The publish pipeline — the heart of the design

Firestore is the source of truth. R2 holds a **derived, static projection** of it that the
public site reads. Nothing on the read path ever queries Firestore for a list.

### 5.1 Artifacts on R2

```
manifest.json                              ~10 KB   department list + cohort counts + shard revisions
index/{gender}/{classYear}/{deptId}.json   ~15 KB   card-level student records for one cohort
projects/{gender}/{classYear}/{deptId}.json         project cards for one cohort
search/{gender}.json                       ~80 KB gz  {id, name, dept, year} only — lazy-loaded
img/{id}/thumb.webp                        ~20 KB   grid
img/{id}/full.webp                         ~150 KB  profile
staging/thesis/…                           7-day lifecycle rule, per the thesis spec
```

Shard at **department** granularity, not year. One year across the whole faculty is a few
thousand students — a fat file for what is almost always a single-department view.
Department shards make the common case tiny, let a multi-select fetch N small files in
parallel, and mean adding one student invalidates one shard instead of everyone's cache.

`search/{gender}.json` exists only for global name search across cohorts. It is fetched
lazily on first keystroke in the global search box, never on page load.

### 5.2 Manifest shape and cache strategy

```jsonc
{
  "generatedAt": 1750000000000,
  "departments": [ /* full records, active AND inactive */ ],
  "cohorts": {
    "male":   { "2026": { "ece": { "n": 57, "rev": 12 }, "cse": { "n": 12, "rev": 3 } } },
    "female": { "2026": { "arch": { "n": 31, "rev": 5 } } }
  }
}
```

`rev` is a monotonic counter per shard. The client requests
`index/male/2026/ece.json?v=12`, so shards can be cached immutably forever and a
regeneration invalidates exactly one URL. The manifest itself is served with a short TTL
(60 s) — it is ~10 KB, so re-fetching it is cheap, and it is the only thing that must be
fresh.

`cohorts` does three jobs at once: it tells the filter which options exist, supplies the
counts rendered beside each option, and guarantees the client never requests a shard that
404s.

### 5.3 Image pipeline

**The transform runs in the browser; the server validates the result.**

Doing the WebP encode server-side would spend Vercel CPU-hours on the one action that
spikes hardest — a whole cohort registering in the week the site launches. Hobby allows 4
CPU-hours per month total. Canvas encoding in the browser costs zero of them, and it also
means the 8 MB original never crosses the network.

**Client, before upload:**

1. Downscale to two sizes on a `<canvas>` — `thumb` (max 400 px) and `full` (max 1000 px).
2. Encode both to WebP (`canvas.toBlob("image/webp", 0.8)`). Re-encoding through canvas
   also drops EXIF, which matters: phone photos carry GPS coordinates.
3. Upload both directly to R2 with presigned PUTs. The file never passes through a Vercel
   function — the same reason the thesis spec uses presigned PUTs, and the same 4.5 MB
   request-body cap applies.

**Server, on commit — because a client-side check is not a check:**
4. Validate by **magic bytes** that both objects really are WebP.
5. Reject if `full` exceeds 250 KB or either object's dimensions exceed the cap.
6. Delete the R2 objects on any validation failure; an object we already know is bad has no
   reason to sit in the bucket.
7. Object keys are randomized server-side. Never the user-supplied filename.

The grid loads `thumb` only. Sixty cards at 20 KB is 1.2 MB; the same grid at `full` size
is 9 MB. That difference is the entire mobile experience and a meaningful chunk of the
storage budget.

**Fallback:** if a browser cannot encode WebP, accept the original through a function and
transform server-side — but log it, because if that path is taking real traffic the CPU
budget needs watching.

### 5.4 Regeneration

Triggered by admin actions only — approve, edit, archive, delete, department change.
Never by a public request.

```
POST /api/publish   { scope: { gender, classYear, department } | "all" }
```

- Rewrites `manifest.json` plus **only the affected shard**. Never a full rebuild on a
  normal action.
- The manifest is **recomputed from Firestore, not patched.** Counts come from `count()`
  aggregation queries — roughly one per (gender, year, dept) combination, ~96 queries at
  today's shape, each billed at a fraction of a read. Deriving rather than incrementing
  means two admins acting at once cannot corrupt a counter; the next regeneration
  self-heals.
- `scope: "all"` is the recovery path: a full rebuild of every shard and the manifest, safe
  to run any time, exposed as an admin button and an npm script.
- Admin-authenticated, and rate-limited per uid.

### 5.5 Publishing is batched, never per-action

**This is the failure mode that takes the site down on launch week, so it gets its own
section.**

The naive design republishes on every approval. Work it out: one manifest rebuild is
~96 `count()` aggregation queries. If a cohort of 5,000 registers and an admin approves
them over a few days, that is 5,000 rebuilds — **roughly 480,000 Firestore reads against a
50,000/day quota.** The quota dies in the first two hours of approvals, and because
Firestore reads are what the *profile* pages need, the visible symptom is that profiles
stop loading while the admin is doing nothing but clicking Approve.

Approving a student must therefore never trigger a publish directly.

**The design instead:**

1. Any mutation writes a dirty marker: `publishQueue/{gender}_{year}_{dept}` with a
   timestamp. One document per cohort, so a thousand approvals in the same cohort collapse
   into **one** marker, not a thousand.
2. A publisher runs on a **debounce** — a Vercel cron every 5 minutes, plus a "Publish now"
   button in the admin panel for when someone wants to see a change immediately.
3. The publisher reads `publishQueue`, rebuilds only the dirty shards, rebuilds the
   manifest **once** for the whole batch, then clears the markers it processed.
4. Markers are cleared only after a successful write. A failed publish leaves the cohort
   dirty and the next run retries it — the queue is the retry mechanism, so no separate one
   is needed.

Cost after this change: approving 5,000 students across a day is a handful of publisher
runs, each one manifest rebuild plus a few shards. Hundreds of reads instead of hundreds of
thousands.

**The visible tradeoff, which must be in the admin UI:** an approved student appears on the
public site within about five minutes, not instantly. Say so on the approve confirmation
("Published within ~5 minutes, or press Publish now"), or the admin will approve someone,
refresh the public page, see nothing, and approve them again.

### 5.6 Registration spikes

A whole cohort signing up in one week is the expected launch pattern, not an edge case.
What it costs, per student: one `pending` create, one `profiles` create, two presigned-URL
calls, one commit call — then one write on approval. Call it ~6 writes end to end.

5,000 students × 6 = **30,000 writes against a 20,000/day quota.** That is fine spread over
a week and fatal in a day.

So: **admissions open per cohort, not to everyone at once.** Announce to one department at
a time, or one class year at a time. This is a rollout decision, not a code change, but it
belongs in the plan because nothing in the code will stop 5,000 people from signing up on
the same evening if that is what the announcement invites.

If a spike happens anyway, Firestore write failures surface as a retryable error. The
submission form must therefore hold the user's input and offer a retry rather than losing
it — a form that discards a student's typed profile on a quota error is how you lose that
student permanently.

---

## 6. Security rules

Written as code in `firestore.rules`, deployed from the repo, never edited in the console.

- `students`, `projects`, `departments` — public read; writes admin-only, except a team
  member editing a project they belong to (`memberUids` contains their uid), per the
  existing rules' logic.
- `departments` — id immutable on update; **no delete rule exists at all** (archive via
  `active: false`).
- `pending` — a signed-in user may create their own submission and read only their own.
- `projects/{id}/thesis` and `/proposal` — world-readable, **not client-writable**. Written
  exclusively by the server through the Admin SDK, per `THESIS_UPLOAD_SPEC.md`.
- `projectAudit` — members may append; nobody may edit or delete an existing entry; the
  `uid` field is forced to equal the writer's; admin-only read.

Rules ship with tests (`@firebase/rules-unit-testing`) run against the emulator. A rules
change with no accompanying test is not done.

---

## 7. Local development and secrets

The agent needs to run and test freely. That is fine, and it requires exactly one
precaution, stated first because everything else depends on it.

### 7.1 Two Firebase projects. Non-negotiable

| | Project | Who holds the credentials |
|---|---|---|
| Development | `eece-azhar-dev` | `.env.local` on the developer's machine and in the agent's environment |
| Production | `eece-azhar` | **Vercel environment variables only.** Never on a local disk. |

Production credentials must never appear in any `.env*` file. The migration scripts in this
repo perform whole-node writes; an agent that has production credentials and a shell can
destroy the real database with one mistaken argument, and the dry-run convention is a habit,
not a guardrail.

Same split for R2: a `eece-azhar-dev` bucket for local work, the real bucket reachable only
from deployed environments.

The Firebase emulator suite covers most local work with no credentials at all. Prefer it;
fall back to the dev project only when testing something the emulator does not cover
(real Google sign-in, R2 round-trips).

### 7.2 `.env.local`

Next.js gitignores `.env*.local` by default — **verify that line is present in
`.gitignore` before the first commit**, and commit `.env.example` with the key names and
empty values so the shape of the config is in version control.

```bash
# ─── Firebase client config — PUBLIC BY DESIGN, ships in the browser bundle ───
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=

# ─── Public asset origins ───
NEXT_PUBLIC_R2_PUBLIC_BASE=https://pub-<hash>.r2.dev
NEXT_PUBLIC_SITE_URL=http://localhost:3000

# ─── SERVER ONLY — never prefixed NEXT_PUBLIC_, never imported client-side ───
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=          # whole PEM, \n escapes handled in code

CLOUDFLARE_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=eece-azhar-dev

ADMIN_EMAILS=                  # comma-separated

# ─── Archiving (phase 7) ───
ZENODO_TOKEN=
ZENODO_SANDBOX=1               # keep at 1 until the real flow is proven
IA_ACCESS_KEY=
IA_SECRET_KEY=

# ─── Local switches ───
USE_FIREBASE_EMULATOR=1
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
```

The Firebase **web** API key is not a secret — it identifies the project, and access is
controlled by security rules. It already ships in today's `portal.js`. The Admin SDK
private key, the R2 secret, and the Zenodo/IA tokens are the opposite, and leaking any of
them is unrecoverable without a rotation.

### 7.3 Making the leak impossible rather than unlikely

All server-side environment access goes through one module:

```ts
// lib/env.server.ts
import "server-only";           // importing this from a client component is a BUILD ERROR
export const env = { /* … */ };
```

`import "server-only"` converts the most likely and most damaging mistake — reaching for a
secret from a component that happens to be client-side — from a silent `undefined` at
runtime into a failed build. Nothing outside this module may read `process.env` for a
non-public variable.

### 7.4 Scripts

```bash
npm run dev              # Next.js against the emulator
npm run emu              # firebase emulators:start --import=./seed
npm run seed             # load fixture data into the emulator
npm run rules:test       # rules unit tests
npm run publish:all      # full manifest + shard rebuild (dev bucket)
npm run budget           # §8 — the read-path guard
npm run e2e              # Playwright
```

`npm run seed` loads a fixture set that includes **both genders, at least three
departments and at least two class years**. A single-cohort fixture will let every
gender-scoping and multi-select bug through, and those are the bugs this whole rewrite is
about.

Also seed a **5,000-record synthetic set** behind `npm run seed:scale`. The scale
assumptions in §1 are worth exactly nothing until a grid has actually rendered against
five thousand rows.

---

## 8. `npm run budget` — the invariants as a test

Playwright loads the yearbook against the seeded dev project, records every network
request, and fails the build if:

- Any request goes to `firestore.googleapis.com` before a profile card is opened.
- Total transfer for a cold yearbook load exceeds **250 KB** (excluding images).
- Any image request returns more than **250 KB**, or is not `image/webp`.
- Any data or image request is served from the Vercel origin rather than the R2 base.
- The number of requests to the Vercel origin on a page load exceeds **12**.

This is the only mechanism that keeps §1.2 true six months from now, when someone adds a
"recently joined" widget that reads a collection. Write it in phase 2, before there is
anything to regress.

Playwright notes carried over from the existing `verify` skill: launch system Chrome via
`executable_path="/usr/bin/google-chrome"` rather than `playwright install`, and use
`wait_until="domcontentloaded"` — `"load"` hangs on the background audio element.

---

## 8b. What happens when a limit is hit

Vercel Hobby pauses the project rather than billing; Firestore Spark refuses reads past
quota. Neither degrades gracefully on its own, so the app has to.

The architecture gives one large gift here for free: **the 95% path has no database.** If
Firestore's daily read quota is exhausted, the home page, the yearbook, every filter, the
search and the project grid all keep working perfectly, because they are static files on
R2. Only profile and project *detail* pages fail. Design for that:

- A failed detail-page fetch renders the card data already in the shard — name, photo,
  department, year — with a short note that full details are temporarily unavailable.
  Never a white screen, never a stack trace.
- A stale manifest is harmless: it means counts are a few minutes old. Do not block
  rendering on a manifest refresh.
- A failed publish leaves the previous shard in place. The site shows slightly old data
  instead of nothing.

### Monitoring

There is no free alerting on these quotas, so this is a documented weekly habit, not
automation:

- Firebase console → Usage: reads/day, writes/day, storage.
- Vercel dashboard: bandwidth, edge requests, CPU-hours against the monthly cap.
- Cloudflare R2: storage total and Class A/B counts.

Anything crossing **60%** of its allowance is the trigger to look at why, not the moment to
upgrade. The read-path invariants in §1.2 mean a sudden jump is almost always a regression,
not organic growth.

**Spark vs Blaze, for the owner to decide:** Blaze keeps the same free allowances and only
charges beyond them, which converts downtime into a small bill. But Firebase has no hard
spending cap — budget alerts are alerts, not limits — so a runaway loop on Blaze bills real
money where the same loop on Spark just stops. For a university site with no revenue, the
hard stop is arguably the safer failure. Staying on Spark is the default of this plan.

---

## 9. Phases

Every phase ends with something running that you can open and use.

The new app builds in its own Vercel project and gets its own `.vercel.app` address from
phase 0, so there is always a working link to check progress against. The old site stays up
on its current address meanwhile — **not to protect users, since there aren't any yet, but
because you cannot half-migrate a codebase.** You need the old code intact and running to
reference while writing the new one, rather than living with a broken repo for weeks.

Nothing about this requires a careful rollout. When the new app is ready you either move
the address over (§9.1) or just send people the new link.

| Phase | Deliverable |
|---|---|
| **0** | Repo scaffold, Tailwind, `env.server.ts`, `.env.example`, `.gitignore` verified, dev Firebase project + dev R2 bucket, emulator + seed scripts. Deployed preview shows a static placeholder. |
| **1** | Firestore schema, `firestore.rules` + `firestore.indexes.json` + rules tests. RTDB → Firestore migration script with dry-run and backup. Opaque ids; the old key scheme dies here. |
| **2** | The publish pipeline: `publishQueue`, the debounced cron publisher (§5.5), manifest, shards, `count()` aggregations, `publish:all`. **`npm run budget` written now**, before any UI exists to regress. |
| **3** | Public read path: routes, gender scoping, the grid, multi-select filter with counts from the manifest, client-side search, lazy `search/{gender}.json`. Zero Firestore reads — enforced by phase 2's check. |
| **4** | Detail pages: `/profile/[id]` and `/project/[id]` on ISR, per-page OG tags and titles, deep links, back-navigation behaviour. |
| **5** | Auth, the submission portal, `pending`, admin approvals, the image pipeline (§5.3). Approvals trigger republish. |
| **6** | Project editor, gender/department/year-scoped member picker (all three hard-locked, no override toggles), `projectAudit`. |
| **7** | Thesis upload — folds in `THESIS_UPLOAD_SPEC.md` unchanged: presigned PUT to R2 staging, `commit`, admin approval, Zenodo, IA mirror. |
| **8** | Copy rewrite and branding per §8 of the scope spec, sitemap, SEO. **`seed:scale` to 5,000 records, budget re-verified against it, and a real load test:** 500 concurrent cold loads of the yearbook, plus a simulated batch of 1,000 approvals with the Firestore read count measured before and after. Numbers on paper do not count. |
| **9** | Cutover (§9.1). |

### 9.1 Cutover

**The site has no dependent audience yet — it is shared among friends, not announced to a
cohort. So this step is short by design.** Downtime during the switch costs nothing. What
still costs something, permanently, is losing data that real people typed in by hand. Every
instruction below protects the data; none of them protect uptime.

1. Back up production RTDB — the full `students`, `profiles`, `projects`, `pending` dump —
   to a file you keep off the machine. Same as the existing `scripts/backup/` convention.
2. Run the phase-1 migration against production Firestore. **Dry-run first, read the
   output, then `--commit`.**
3. `publish:all` against the production R2 bucket.
4. Spot-check: open five real profiles and three real projects on the new deployment.
   Confirm photos, teams, tracks and department labels all survived.
5. In Vercel, move the `eece-azhar.vercel.app` and `eece57-azhar.vercel.app` aliases from
   the old project to the new one. This is a settings change and takes about a minute.
6. **Do not delete the old Firebase project or the old repo.** Keep both for 30 days. Not
   because the site might go down, but because the migration bug you find in week two needs
   the original to compare against. Deleting it on day one because everything looks fine is
   how a subtle field-mapping error becomes permanent.

If you would rather not touch the aliases at all, that works too: just tell people the new
URL. With no real audience, the address is a convenience, not a commitment.

---

## 10. Acceptance checklist

**Budget**

- [ ] `npm run budget` passes, and fails when a Firestore call is deliberately added to the grid.
- [ ] A cold yearbook load against the 5,000-record seed transfers under 250 KB excluding images.
- [ ] Loading the yearbook, changing every filter, and running a search produces **zero** Firestore reads.
- [ ] Opening a profile produces exactly one Firestore read; opening it again within the ISR window produces zero.
- [ ] No image in the bucket exceeds 250 KB; every one is WebP; every one has EXIF stripped.
- [ ] No data or media request is served from the Vercel origin.

**Scale and resilience**

- [ ] 1,000 simulated approvals produce **fewer than 2,000 Firestore reads** in total. (Per-action publishing would produce ~96,000. This single check catches the worst failure mode in the plan.)
- [ ] 500 concurrent cold yearbook loads complete with no errors and no measurable slowdown.
- [ ] With Firestore reads deliberately blocked, the home page, yearbook, filter, search and project grid all still work; only detail pages degrade, and they degrade to card data plus a readable notice.
- [ ] A deliberately corrupted or missing manifest does not blank the site.
- [ ] A failed publish leaves the previous shard intact and the cohort still marked dirty; the next cron run repairs it with no manual step.
- [ ] Photo upload spends zero Vercel CPU on the happy path — the transform is client-side and the file goes straight to R2.
- [ ] A submission that fails on a quota error preserves everything the user typed and offers a retry.
- [ ] The admin approve dialog states the ~5-minute publish delay.

**Correctness**

- [ ] `/yearbook/boys?dept=ece,cse&year=2026,2025` restores exactly that state on cold load and refresh.
- [ ] No girls' route can surface a Mechanical or Petroleum option at any count.
- [ ] Renaming a student changes no document id and breaks no project reference.
- [ ] Renaming a department requires no migration.
- [ ] A non-member cannot write to a project they are not on (rules test, not UI test).
- [ ] `projects/{id}/thesis` rejects a client write (rules test).
- [ ] Two admins approving simultaneously leave the manifest counts correct.
- [ ] `publish:all` on a corrupted manifest fully restores it.

**Secrets**

- [ ] `.env*.local` is gitignored and no secret is in git history.
- [ ] Importing `lib/env.server.ts` from a client component fails the build.
- [ ] No production credential exists in any local file or in the agent's environment.
- [ ] The dev project and dev bucket are the only ones reachable from `.env.local`.

**Cutover**

- [ ] A full RTDB backup exists off-machine before the production migration runs.
- [ ] The production migration dry-run output was read by a human before `--commit`.
- [ ] Five real profiles and three real projects were opened and verified after migration — photos, teams, tracks, department labels.
- [ ] The old Firebase project and repo are still intact 30 days after the switch.
