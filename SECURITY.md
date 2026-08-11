# Security & recovery

What this document is for: the site holds a graduating class's records, and the
realistic threat is not a sophisticated attacker. It is someone learning their
way around — a student with a scanner, a friend who has been shown a tutorial,
or the admin's own Google account left signed in on a shared machine. Whoever
it is, the question that decides whether it is an afternoon or a term's work is
the same: **can it be undone?**

So the design goal here is not "unbreakable". It is:

1. The obvious ways in are closed.
2. Anything destroyed can be put back.
3. Destruction is slow and noisy, never quiet and instant.

---

## 1. What is already closed

Firestore rules (`firestore.rules`, enforced by 44 tests in `tests/rules.test.ts`):

| Surface | Rule |
| --- | --- |
| `students` | public per-document read; **listing is admin-only** (a query would dump every student's Gmail) |
| `students` write | admin, or the record's own claimed owner, and only self-service fields |
| `projects` | public read; team members may edit their own; **delete denied to every client** |
| `profiles` | per-document read; listing admin-only; nobody can grant themselves `isAdmin` |
| `settings`, `usernames`, `trash` | denied in **both** directions — server-only, via the Admin SDK |
| `projectAudit` | append-only; `update` and `delete` are `false` for everyone |

The public API surface is rate-limited per IP (`/api/notify`, uploads), and
every admin route verifies a Firebase ID token server-side — the client's claim
about who it is is never trusted.

**None of that stops the realistic case**, which is not a rules bypass. It is
someone using a credential the site already trusts. Everything below is about
that.

---

## 2. Backups — the part that actually matters

This project runs on Firebase's **Spark** plan, where the two managed recovery
paths do not exist: point-in-time recovery and scheduled Firestore exports are
both Blaze features. (The console hides this — it reports "Missing or
insufficient permissions" and only admits `billing disabled` behind *View
details*.) Without our own backup there is **no way back from a wipe**.

**The published R2 shards are not a backup.** They are a deliberately lossy
projection: `lib/publish/build.ts::toStudentCard` drops `email` and `ownerUid`,
the two fields that decide who may claim a card. Restoring from R2 would give
back the yearbook and give the accounts to nobody.

### How it runs

```text
.github/workflows/backup.yml   (daily, 02:40 UTC)
        │  curl -H "Authorization: Bearer $CRON_SECRET"
        ▼
GET /api/cron/backup           (the deployed app, which already holds the
        │                       service-account credentials)
        ▼
dumps/YYYY-MM-DD.json  +  latest.json  +  assets/  →  a PRIVATE repo
```

The separation is the point: **the credentials that can write the site and the
credentials that can reach the backups are disjoint.** Whoever holds the
Firebase key or the R2 keys cannot touch the backup repo; whoever holds the
backup token cannot touch the site. A copy also goes to the workflow's
artifacts (90 days), so losing the backup repo is not losing the backups.

The workflow refuses to commit a dump with fewer than 10 documents or zero
students. A backup job that reports green every morning while writing an empty
file is worse than no backup job at all.

### Taking one by hand

Before any migration with `--commit`, any bulk edit, anything frightening:

```bash
npm run backup                 # → scripts/backup/dumps/<timestamp>.json (gitignored)
npm run backup -- --no-assets  # skip the R2 inventory
```

### Restoring

```bash
npm run restore -- <dump.json>                        # dry run — prints the plan, writes nothing
npm run restore -- <dump.json> --commit               # restores only what is MISSING
npm run restore -- <dump.json> --commit --overwrite   # also rewinds documents that still exist
npm run publish:all                                   # rebuild the R2 projection afterwards
```

`--commit` alone is the wipe case, and it is the default because it cannot
clobber an edit made after the dump was taken. `--overwrite` discards every
change since the dump — reach for it only when the damage is corruption rather
than deletion. The script takes a safety dump of the current state before
writing anything, and refuses outright if the dump belongs to a different
Firebase project.

### Binary assets

Photos and covers live in R2, not Firestore. The **files themselves** are
backed up too, into `assets/` in the same repo — a student's photo was
uploaded once and has no other copy anywhere, so an inventory alone would only
be able to tell us precisely what we had lost. About 60 files, 4.5 MB, fetched
straight from the public bucket URL, which is why the backup job needs no R2
credentials at all.

Unchanged files are skipped by etag, so a daily run costs a few requests
rather than the whole bucket.

Deliberately **not** backed up:

- `index/`, `projects/`, `search/`, `manifest.json` — the published projection.
  `npm run publish:all` rebuilds every byte of it from Firestore, so keeping it
  would be backing up a cache.
- `staging/` — half-finished uploads the app clears up itself.
- Books and proposals are not in R2 at all: they go to Zenodo and archive.org
  under permanent DOIs, which is already a third-party copy.

Putting them back:

```bash
npm run restore:assets -- <backup-repo>/assets              # dry run
npm run restore:assets -- <backup-repo>/assets --commit     # upload what is MISSING
```

### Sweeping orphaned images

The client deletes a photo it replaces, but only when the save succeeds. The
upload happens *before* the save that records its key, so a save that fails
validation, a double-clicked button, or a closed tab each strand an object
nothing will ever refer to. Measured on 2026-08-11: 25 such objects, 1.69 MB,
**42% of the image bytes in the bucket**. No amount of "remember to delete it"
logic catches a tab that closed, so there is a sweep instead:

```bash
npm run gc:assets                       # dry run — prints, deletes nothing
npm run gc:assets -- --commit           # save a local copy, then delete
npm run gc:assets -- --min-age-days=30  # be more cautious still
```

**Kept, deliberately** — the sweep's job is to be wrong in the safe direction:

- anything referenced by a document, including keys stored only as an id
  (`img/<id>/full.webp` is built from an id, and checking only whole keys
  produced a false positive the first time this was measured by hand);
- anything referenced by a **published shard**. Firestore is the source of
  truth, but the browser renders the R2 projection, which is only rebuilt on
  publish — a shard can still point at a photo Firestore has moved on from, and
  deleting that would blank a face on the live site;
- anything newer than 7 days, because an upload legitimately exists in the
  bucket before the save that records it;
- anything with a missing or unparseable timestamp;
- `manifest.json`, `index/`, `projects/`, `search/` — the site's own output.

It **refuses to run** if the database read returns zero documents (with no
references, every object looks like an orphan) or if a shard cannot be read.
Before deleting it downloads every object into `scripts/backup/swept-<stamp>/`,
so a mistake is undoable from local disk as well as from the backup repo. The
rules are in `lib/backup/orphans.ts` with 13 tests, every one of which asserts
that something is *kept*.

Run it manually, not on a schedule: an unattended process whose job is to
delete files is the opposite of everything else in this document, and 1.7 MB a
quarter does not justify one.

### The drill

**A backup nobody has ever restored is not a backup — it is a file.** Run this
once a term, and after any change to the schema:

```bash
npm run emu                                  # terminal 1
npm run seed                                 # terminal 2
USE_FIREBASE_EMULATOR=1 npx tsx scripts/backup.ts --no-assets --out=/tmp/drill.json
curl -X DELETE "http://127.0.0.1:8080/emulator/v1/projects/<project-id>/databases/(default)/documents"
USE_FIREBASE_EMULATOR=1 npx tsx scripts/restore.ts /tmp/drill.json --commit
```

Last run: **2026-08-11**. A full wipe (60 documents → 0) restored to a
byte-identical database; a partial deletion of 5 students restored all 5 while
leaving a legitimate post-backup edit untouched. The asset path was proved
separately against production: 60 files downloaded from the public bucket, and
one round-tripped back through `restore:assets` byte-identical with the right
Content-Type.

---

## 3. Deletion is reversible, slow, and loud

Nothing is deleted straight out of Firestore any more.

**Reversible.** Every admin delete copies its documents into `trash` first
(`lib/trash.ts`) and only then removes them. A failed trash write aborts the
delete rather than proceeding without a copy. Entries keep the full record —
emails, ownerUids — for **60 days**, then the publish cron purges them
(Firestore's own TTL is Blaze-only, so expiry is swept by something that runs
whether or not anyone visits).

```bash
npm run trash                       # what is recoverable
npm run trash -- --show=<id>        # the full contents of one entry
npm run trash -- --restore=<id>     # put it back
```

A restore only writes documents that are still *missing*. If the record exists
again, it is left alone — overwriting it would discard whatever happened since,
which is a second incident on top of the first.

**Slow.** `lib/delete-guard.server.ts` caps deletions at **6 per 10 minutes per
admin**. An admin tidying up never notices; a session walking the whole yearbook
gets six documents in and then a wall. A blocked call destroys nothing at all —
the guard runs before any read or write.

**Loud.** Every deletion sends an email (red, unlike every other notification)
naming what went, who did it, and the recovery id. An unexpected one is the
alarm. This is why `/api/notify` — which is public — cannot send the `delete`
type: a forged alarm is how a real one gets taught to be ignored.

**Server-only.** `public/portal.js` no longer imports `deleteDoc` or `addDoc` at
all. The last client-side delete (`adminDeleteProject`) moved to
`/api/admin/projects/delete`, and the rules now refuse a client delete on
`projects` outright. A browser tab cannot destroy anything on this site.

---

## 4. What is left to the account, not the code

No amount of this survives the admin's Google account being taken. That
account can delete through the legitimate UI, and the site is supposed to let
it — the trash and the backups are what make even that survivable, but they are
recovery, not prevention.

Worth doing, in this order:

1. **Two-factor / passkey on the admin Google account.** Single biggest win
   available, and it is a five-minute setting.
2. Two-factor on GitHub, Vercel and Cloudflare — a push to `main` deploys, and
   the backup repo lives on GitHub.
3. Rotate `CRON_SECRET` if it is ever pasted anywhere. Note what it now reaches:
   `/api/cron/backup` returns the entire database, emails included. Treat it as
   a credential, not a nuisance parameter.
4. If the free-tier constraint is ever relaxed, **Blaze with a $1 budget cap**
   buys point-in-time recovery — rewinding the whole database to any moment in
   the last 7 days. Usage stays inside the free allowance; the plan change is
   what unlocks the feature.

---

## 5. If it happens anyway

1. **Don't delete anything, don't "fix" the data.** Every minute of live
   editing is a minute the backup diverges from reality.
2. Revoke first: change the admin Google password, sign out all sessions, then
   rotate `CRON_SECRET` and the Firebase service-account key.
3. Check `npm run trash` — if it went through the admin UI, it is all sitting
   there and a restore is one command.
4. Otherwise take the newest dump from the backup repo (`latest.json`) and run
   `npm run restore -- latest.json` — dry run first, always.
5. `npm run publish:all` to rebuild the public projection.
6. `/projectAudit` is append-only and outlives the documents it describes — it
   is the one place that still knows who did what.
