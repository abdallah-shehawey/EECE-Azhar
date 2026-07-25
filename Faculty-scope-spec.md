# Spec Addendum — Faculty-Wide Scope, Gender Separation & Data-Driven Departments

> Folds into the rewrite plan. Implement it **phase by phase**; the site must be
> deployable and working at the end of every phase.
>
> This is a **data-model change**, not a feature. It belongs in the rewrite's data
> phase. Do not bolt it onto the current vanilla-JS site — that would mean writing
> and running the migration twice.

---

## 0. What changes, in one paragraph

The site stops being "EECE, Class of 2026" and becomes the yearbook and GP archive for
the **whole Faculty of Engineering at Al-Azhar University** — every department, every
cohort, boys and girls. `university` and `faculty` stop being fields. `gender` stops
being a filter chip and becomes the outermost scope of the entire application.
`department` stops being a free-text string and becomes a foreign key into an
admin-editable collection.

---

## 1. University and Faculty are deleted, not locked

Remove both from every form, every filter dimension, and every stored record.

They stay as constants in one config module (`lib/site.ts`):

```ts
export const SITE = {
  university: "Al-Azhar University",
  facultyByGender: {
    male:   "Faculty of Engineering (Boys) — Cairo",
    female: "Faculty of Engineering (Girls) — Cairo",
  },
} as const;
```

`faculty` is **derived from `gender`**, never stored. The boys' and girls' faculties are
two separate institutions; storing a field that can only ever hold one of two values,
both of which are already implied by another field, is a field that will eventually
disagree with itself.

Do not "keep university just in case." Adding it back later is a schema addition, which
is cheap. Carrying a dead column through every query, form, filter and migration is not.

---

## 2. Gender is a scope, not a filter

Today the gender toggle is one filter among several inside the yearbook. That is wrong
for what this site now is. Boys and girls are separate faculties with separate students,
separate projects, separate teams, and (partly) separate departments. Nothing should ever
mix them, and no code path should be able to mix them by accident.

**Gender becomes a route segment:**

```
/yearbook/boys?dept=ece,cse&year=2026,2025
/yearbook/girls?dept=arch&year=2026
/projects/boys?dept=ece&year=2026
/projects/girls
```

Consequences, all of which are the point:

- Filter state is shareable and bookmarkable. "بص على دفعة ٢٥ اتصالات" is a link.
- The available department list is computed from the scope, so a girls' page cannot
  render *Petroleum and Mining* even as a zero-count option.
- Every data fetch is already partitioned by gender (see §6), so leakage is structurally
  impossible rather than a filter that someone forgot to apply.
- The gender switch is a navigation, so browser Back behaves the way a user expects.

`gender` remains a required field on the student record. It is the partition key.

---

## 3. Departments become data

### 3.1 Why, and the trap to avoid

The faculty may open a new department. Hardcoding the list means a deploy for something
that is an administrative fact, not a code change. So the list lives in Firestore and the
admin edits it.

**But the public site must never read Firestore to draw a filter.** The core scaling rule
of this project is that the grid and the search are served entirely from static JSON on
R2, with Firestore touched only when a specific profile is opened. A department list read
on every page load would quietly break that rule and would be the single most-read
document in the system.

So: **Firestore is the source of truth for the admin; R2 is the read path for everyone
else.** Every write to `departments/` regenerates `manifest.json` on R2 (§6). The public
bundle reads the manifest and nothing else.

Do not "simplify" this by having the client read `departments/` directly.

### 3.2 Record shape — `departments/{id}`

```ts
{
  id:      "ece",                 // immutable; also the Firestore doc id
  nameEn:  "Electronics and Communications Engineering",
  nameAr:  "هندسة الإلكترونيات والاتصالات",
  short:   "EECE",                // for cards and badges
  group:   "electrical",          // display-only grouping header; nullable
  genders: ["male", "female"],    // which faculties offer it
  tracks:  ["Digital IC Design", "ASIC Verification", "Embedded Systems", ...],
  active:  true,
  order:   10,
}
```

### 3.3 Seed data

The official structure lists *Electrical Engineering* as one department containing Power &
Machines and Electronics & Communications. **We flatten it into two departments and keep
the official grouping as a display-only header** (`group: "electrical"`, rendered as a
non-selectable heading in the dropdown).

The reason is that nobody browsing this site wants power-and-machines students mixed into
a comms cohort — the two have different tracks, different projects and different
recruiters. The existing dataset already stores them separately. The grouping is a label;
the department is the unit people actually filter by.

| id | nameEn | group | genders |
|---|---|---|---|
| `ece` | Electronics and Communications Engineering | electrical | male, female |
| `epm` | Electrical Power and Machines Engineering | electrical | male, female |
| `cse` | Systems and Computers Engineering | — | male, female |
| `civil` | Civil Engineering | — | male, female |
| `arch` | Architectural Engineering | — | male, female |
| `urban` | Urban Planning Engineering | — | male, female |
| `mech` | Mechanical Engineering | — | male |
| `pme` | Petroleum and Mining Engineering | — | male |

Girls' faculty = the same list minus `mech` and `pme`. That is why there is one collection
with a `genders` flag rather than two parallel lists: the two faculties overlap almost
entirely, and two lists would drift.

**There is no `Other` option anywhere.** Not on the student form, not on the project form,
not in the filter. If a department is missing, the admin adds it to the collection. The
existing `__other` / `data-other` free-text escape hatches on `inputDepartment` and
`pjDepartment` are removed outright — they are what produced the inconsistent strings the
current migration scripts exist to clean up.

### 3.4 Integrity rules — this is where an admin panel goes wrong

These are not optional. A department id is a foreign key held by potentially thousands of
student and project records; the admin UI must make it impossible to orphan them.

1. **`id` is immutable.** Generated once by slugifying `nameEn` at creation, then locked.
   Firestore rule: `request.resource.data.id == resource.data.id` on every update. The UI
   shows it read-only after creation.
2. **No delete. Ever.** Only `active: false`. A department that stopped accepting students
   still has alumni whose cards must keep rendering. Deactivating removes it from *new*
   submissions and from the *default* filter options; it does not remove it from anyone's
   record. The admin UI has no delete button — an "Archive" button and nothing else.
3. **Removing a gender from `genders` behaves the same way** — it blocks new submissions,
   it does not hide or break existing records. Before saving, the UI shows the live count:
   *"142 students and 31 projects already use this department in the girls' faculty. They
   will keep rendering. Continue?"*
4. **`nameEn` / `nameAr` / `short` / `order` / `tracks` are freely editable**, because
   nothing keys off them. That is the entire payoff of storing ids instead of strings.
5. **Renaming is not merging.** If the admin ever needs to merge two departments, that is
   a migration script with a dry-run, not an admin-panel action. Do not build a merge UI.

### 3.5 Tracks move under the department

The current track vocabulary — *Digital IC Design*, *ASIC Verification*, *Embedded Linux*,
*Network Security* — is EECE-specific. It is meaningless for Architecture or Civil. Tracks
therefore live on the department record (§3.2) and the track filter and the track picker
both scope to the currently selected department(s).

The existing `normalizeTrack()` canonicalisation logic in `scripts/normalize-data.js` seeds
`ece.tracks`. Every other department starts with an empty `tracks` array and gets filled in
by the admin as those cohorts arrive. An empty `tracks` array means the track filter and
the track field are simply not rendered for that department — not rendered empty.

---

## 4. Record changes

### Student

```diff
- university: string
- faculty: string
- department: "Electronics and Communication Engineering"   // free string
+ department: "ece"                                          // department id
  gender: "male" | "female"                                  // now REQUIRED, partition key
  classYear: "2026"
  tracks: string[]                                           // validated against dept.tracks
```

### Project

```diff
- university: string
- faculty: string
- department: "Electronics and Communication Engineering"
+ department: "ece"
+ gender: "male" | "female"        // NEW — does not exist today at all
  classYear: "2026"
```

A project's `gender`, `department` and `classYear` are set at creation and are what the
member picker filters against (§5). They are admin-editable afterwards; changing them
**does not** auto-remove team members who no longer match — it flags them in the editor
with a warning so the admin decides. Silently dropping people from a team on a field edit
is data loss.

---

## 5. The graduation-project member picker

The picker in `openProjectEditor()` currently searches the entire student pool by name.
It must now be scoped.

| Dimension | Behaviour |
|---|---|
| `gender` | **Hard lock.** Never overridable, no toggle, not even for the admin. Boys and girls are separate faculties; a mixed team is not a real thing. |
| `classYear` | Filtered by default, with an admin-only **"Show all years"** toggle. |
| `department` | Filtered by default, with an admin-only **"Show all departments"** toggle. |

The two toggles are not padding. A student who repeated a year, or a genuinely
cross-department project (common in large civil/architecture work), will otherwise force
you into the database console by hand the first time it happens. The toggle is off by
default, it is visible only to the admin, and when it is on the picker shows each
candidate's department and year on their row so a wrong pick is obvious.

**Implementation note:** the candidate pool for the default (un-toggled) case is exactly
one static shard — `index/{project.gender}/{project.classYear}/{project.department}.json`
(§6). The picker therefore needs **zero database reads**. The "show all" case fetches the
shards listed under that gender+year in the manifest, in parallel.

---

## 6. Static index — sharding and the manifest

### 6.1 Shards

```
index/{gender}/{classYear}/{deptId}.json
```

Card-level fields only — `id`, `name`, `photo`, `department`, `tracks`, `color`, `slug`.
Not the full profile. Opening a profile is what hits Firestore, and it is the only thing
that does.

Shard at department granularity, not at year granularity. One year across the whole
faculty is a few thousand students; that is a fat single file for the common case, which
is a single department. Department shards make the common case tiny, let multi-select
fetch N small files in parallel, and let each one cache independently — so adding a
student to `ece/2026` does not invalidate the whole cohort for everyone else.

### 6.2 `manifest.json`

One small file at the bucket root. It is the only thing the app fetches before it knows
what else to fetch.

```jsonc
{
  "generatedAt": 1750000000000,
  "departments": [ /* full records, active AND inactive */ ],
  "cohorts": {
    "male":   { "2026": { "ece": 57, "cse": 12 }, "2025": { "ece": 43 } },
    "female": { "2026": { "arch": 31 } }
  }
}
```

`cohorts` does three jobs at once: it tells the filter which options actually exist, it
supplies the live counts beside each option (which `_countsForDimension()` currently
computes client-side over the whole student array), and it guarantees the app never
requests a shard that 404s.

Inactive departments ship in `departments` because old records still reference them and
need a display name — but they are excluded from *new-submission* dropdowns and shown in
the filter only when a cohort actually contains them.

### 6.3 Regeneration

A serverless function regenerates on: department create/update, student approve/edit/delete,
project approve/edit/delete. It rewrites `manifest.json` plus **only the affected shard** —
never a full rebuild. Regeneration is admin-triggered and rare, so it can be synchronous
and simple.

---

## 7. Migration

One script, dry-run first, backup before any write — same shape as
`scripts/normalize-data.js` and `scripts/migrate-projects.js`. Do not deviate from that
pattern; it has already caught real problems.

**Order matters:**

1. **Audit `gender` first.** Print every student record with a missing or unrecognised
   gender. `gender` becomes the partition key, so a record without one disappears from
   *both* faculties — it does not fail loudly, it silently vanishes. Fix these by hand
   before running anything else. This audit is the single highest-risk step in the whole
   addendum.
2. Seed `departments/` from the table in §3.3.
3. Students: map `department` → id. The current canonical value is
   `"Electronics and Communication Engineering"` → `ece`. Include a fuzzy safety net for
   the pre-normalisation variants (`"Electronics & Communication"`, `"EECE"`, etc.) and
   **fail the run loudly on anything unmapped** rather than defaulting.
4. Students: delete `university` and `faculty`.
5. Projects: set `gender: "male"`, `department: "ece"`, `classYear: "2026"` for every
   existing record — all current projects are boys' EECE 2026 — and delete
   `university` / `faculty`.
6. Move the canonical track vocabulary onto `departments/ece.tracks`.
7. Generate the manifest and all shards.

---

## 8. Positioning, copy and branding

### 8.1 What the site is now — the positioning every word must follow

The site exists to **bring together the students and graduates of the Faculty of
Engineering at Al-Azhar University, across every department and every cohort, and to
publish the graduation projects they built.**

That is the whole mission, and it has two halves that the copy must give equal weight:

1. **The people.** A permanent record of who was in each class — searchable years later by
   a junior looking for a mentor, a recruiter looking for a hire, or a classmate who lost
   touch. This is not a snapshot of one cohort; it is an accumulating archive, and it gets
   more valuable every year, not less.
2. **The work.** Every graduation project, its team, and its thesis book — so that work
   which currently dies on a departmental shelf becomes something a junior can find,
   read and build on. A student in 2031 should be able to find what a 2026 team did.

**The site addresses graduates, not just current students.** Today's copy speaks entirely
to someone who is about to graduate this year. Most people who ever use this site will
have graduated years ago. Copy that says "your class" or "your classmates" or is written
in the present tense of graduating quietly excludes them, and they are the majority.

### 8.2 The rewriting rule

**No user-facing string may name a specific department, a specific cohort, or a specific
gender unless it is describing the scope the user is currently in.**

Every occurrence of *EECE*, *Electronics*, *Communication*, *Class of 2026*, or *2026* in
static copy is either deleted or replaced with a value from the current scope. If a string
would read wrong for a 2019 Architecture graduate from the girls' faculty, it is wrong.

A quick test to apply to every headline before shipping it: *would this sentence still be
true and still feel addressed to me if I graduated from Civil Engineering in 2019?*

### 8.3 Specific strings to fix

Currently hardcoded to a single cohort — all of these must become scope-aware or be
replaced outright:

- `<title>` — "EECE — Class of 2026 · Al-Azhar University"
- The yearbook heading "Class of 2026" and the subtitle
  "Electronics & Communication · Faculty of Engineering · Al-Azhar University"
- `og:title`, `og:description`, `og:site_name`, `og:image:alt`, `twitter:*`,
  `<meta name="description">`, `<link rel="canonical">`
- The home-page hero and the three feature cards
- The feature card reading "Browse classmates by university, faculty, department, class
  year and gender" — university and faculty no longer exist; it browses by faculty scope,
  department and class year
- The feature card "Publish your graduation project and team so juniors and recruiters can
  discover what your class built" — right idea, wrong tense; it is also an archive of what
  past classes built
- The "How it works" steps, which assume a current student submitting for the first time
- The `ADMIN_EMAIL` contact copy in the empty-project state
- The deployment domain `eece57-azhar.vercel.app` and the R2 CORS `AllowedOrigins` list
  in the thesis spec, which enumerates it explicitly

### 8.4 Naming and per-scope titles

The product name drops the department. Something like **Azhar Engineering Yearbook** —
final wording is the owner's call, but it must contain neither a department nor a year.

Page titles and OG tags are generated from the active scope, because link previews are how
this site actually spreads:

| Route | Title |
|---|---|
| `/` | Azhar Engineering Yearbook — Al-Azhar University |
| `/yearbook/boys` | Yearbook · Faculty of Engineering (Boys) — Al-Azhar |
| `/yearbook/boys?dept=ece&year=2026` | Electronics & Communications, Class of 2026 · Boys — Al-Azhar Engineering |
| `/projects/girls?dept=arch` | Architecture Graduation Projects · Girls — Al-Azhar Engineering |

The cohort name appears **because the user navigated to that cohort**, never because it is
baked into the template. That distinction is the entire section.

---

## 9. Phases — each ends deployable

| Phase | Deliverable |
|---|---|
| **1** | `departments/` collection + seed + admin CRUD (immutable id, archive-only, count warnings) + `manifest.json` generation. Public site unchanged and still on its hardcoded values. |
| **2** | Gender audit + full migration, dry-run reviewed and committed. Records now carry department ids and project gender. Site reads the new fields. |
| **3** | Gender as a route scope (`/yearbook/boys`). Forms read the department list from the manifest. `university` / `faculty` gone from the UI. |
| **4** | Filter rework: multi-select department + class year, gender-scoped options, counts from the manifest, state in the URL. Index shards live; the grid stops touching the database. |
| **5** | Project `gender` in the create/edit form + member-picker scoping + the two admin override toggles. |
| **6** | Full copy rewrite to faculty-wide positioning (§8), product rename, per-scope titles and OG tags, domain. |

---

## 10. Acceptance checklist

- [ ] No page in the girls' scope can render a *Mechanical* or *Petroleum* option, at any
      count, in any filter or form.
- [ ] `/yearbook/boys?dept=ece,cse&year=2026,2025` restores exactly that filter state on a
      cold load and on refresh.
- [ ] Loading the yearbook, changing filters, and searching all complete with **zero**
      Firestore reads. Opening a profile is the first read.
- [ ] The admin renames a department; every existing card and project shows the new name
      with no migration and no broken link.
- [ ] The admin archives a department; existing students still render, new submissions
      cannot select it.
- [ ] A department id cannot be edited after creation, from the UI or through a direct
      write (rules enforce it).
- [ ] There is no delete button for a department anywhere.
- [ ] Creating a boys' ECE 2026 project and typing a name in the member picker surfaces
      only boys, only ECE, only 2026 — and the admin toggles widen it correctly.
- [ ] The member picker performs zero database reads in the default case.
- [ ] Changing a project's `classYear` warns about now-mismatched members instead of
      removing them.
- [ ] Every student record has a gender after migration; the audit script reports zero.
- [ ] The migration dry-run output was read by a human before `--commit`.
- [ ] No `Other…` free-text department input exists anywhere in the codebase.
- [ ] `grep -ri "EECE\|Class of 2026\|Electronics"` over the templates and static copy
      returns nothing outside of seed data and scope-generated strings.
- [ ] Every sentence on the home page reads correctly for a 2019 Civil Engineering
      graduate from the girls' faculty.
- [ ] The home page states both halves of the mission — finding people across all cohorts,
      and browsing the graduation projects past classes built.
- [ ] Sharing `/projects/girls?dept=arch` produces a link preview naming that scope, not
      the site default.
