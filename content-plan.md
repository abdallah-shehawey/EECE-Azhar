# Content Plan — Faculty-Wide Copy

> Standalone. Runs on the **current** vanilla-JS site and carries over unchanged to the
> rewrite, because strings survive a framework change even though components do not. This
> is the one piece of work you can do now that is not repeated later.
>
> Supersedes §8 of `FACULTY_SCOPE_SPEC.md`, which described the rules. This one contains
> the finished text.

---

## 1. What the site is

**A permanent record of the students and graduates of the Faculty of Engineering at
Al-Azhar University — every department, every class year, both campuses — and of the
graduation projects they built.**

Two halves, equal weight:

- **The people.** Not a snapshot of one graduating class. An archive that accumulates, and
  is worth more in 2032 than it is today: a junior finding a mentor, a recruiter finding a
  hire, a graduate finding someone they lost touch with.
- **The work.** Every graduation project, its team, and its thesis book — so work that
  currently dies on a departmental shelf becomes something the next cohort can find and
  build on.

### 1.1 The audience mistake the current copy makes

Today every sentence speaks to someone graduating *this year*. But most people who will
ever use this site **already graduated**, and more of them join that group every June. Copy
written in the present tense of graduating — "your class", "your classmates", "publish your
project" — quietly tells a 2019 graduate the site isn't for them.

Write for both. When a sentence can only address one, address the graduate, because they
are the growing majority.

---

## 2. Two rules that decide every string

**Rule 1 — the scope rule.** No user-facing string may name a department, a class year, or
a campus **unless it is describing the scope the user is currently viewing.** The cohort
name appears because the user navigated there, never because it is baked into a template.

**Rule 2 — the 2019 test.** Before shipping any sentence, ask: *would this still be true,
and still feel addressed to me, if I graduated from Civil Engineering in 2019, from the
girls' campus?* If not, rewrite it.

### 2.1 Banned strings

These must not appear in any template, component or static file. `grep` for them (§7).

| Banned | Because |
|---|---|
| `EECE` | One department |
| `Electronics`, `Communication` | One department — allowed only as a value rendered from data |
| `Class of 2026`, `2026` | One cohort — allowed only when generated from the active scope |
| `your class`, `your classmates` | Excludes graduates, as site-level framing |
| `university`, `faculty` as filter or form labels | No longer fields; the university is a constant and the faculty is derived from campus |
| `Other…` on any department input | The department list is closed data (`FACULTY_SCOPE_SPEC` §3.3) |

### 2.2 Vocabulary

| Use | Not |
|---|---|
| students and graduates | students |
| campus (Boys / Girls) | gender, in user-facing text |
| class year | year, batch, دفعة (in English copy) |
| graduation project | GP, project (unqualified) |
| thesis book | book, PDF |

`gender` stays as the field name in code and data. It is only the *label* that becomes
"campus", because that is what it actually means here: two separate faculties.

---

## 3. Where the copy lives

Move every user-facing string out of `index.html` and the JS files into **one module**:

```js
// copy.js  (later: lib/copy.ts)
export const COPY = {
  site: { … },
  home: { … },
  yearbook: { … },
  projects: { … },
  profile: { … },
  portal: { … },
  admin: { … },
  errors: { … },
  meta: { … },
};
```

Three payoffs, and the third is the reason this is step one rather than an afterthought:

1. This problem cannot recur — a stray "Class of 2026" has nowhere to hide.
2. An Arabic version becomes a second object rather than a rewrite (§6).
3. The `grep` check in §7 becomes trivial and reliable.

Scope-dependent strings are **functions**, not constants, so the scope rule is enforced by
the shape of the module:

```js
yearbook: {
  title: ({ department, classYear }) =>
    department && classYear ? `${department}, Class of ${classYear}`
  : department            ? department
  : classYear             ? `Class of ${classYear}`
  :                         "Yearbook",
}
```

---

## 4. The copy

Everything below is final text. Use it as written unless the owner changes it.

### 4.1 Name and tagline

**Recommended: `Azhar Engineers`**

> **Azhar Engineers**
> The people and projects of Al-Azhar Engineering.

It covers both halves without privileging either — "yearbook" would undersell the projects,
"archive" sounds like a filing cabinet — and it contains no department and no year, which
is the whole requirement. Alternatives if the owner prefers: `Azhar Engineering Record`,
`Azhar Engineering Yearbook` (accepting that it undersells the projects).

Final naming is the owner's call. Everything below works with any of the three.

### 4.2 Home — hero

> # Al-Azhar Engineering, class by class
>
> A permanent record of the students and graduates of the Faculty of Engineering — every
> department, every year, both campuses — and the graduation projects they built.
>
> `[ Browse the yearbook ]` `[ See the projects ]`

If the visitor is signed out, a third, quieter line under the buttons:

> Graduated already? Your class may be here. Sign in and claim your page.

That single sentence does more work than any other on the page: it is the only thing that
tells a 2017 graduate this site is about them.

### 4.3 Home — the three cards

> **📷 The yearbook**
> Browse by campus, department and class year. Find the people you graduated with — or the
> senior already working in the field you're heading into.

> **🚀 Graduation projects**
> Every project, its team, and its thesis book. What one class built stays here for the
> next one to read.

> **👤 Your page**
> Photo, tracks, skills, links. Yours to edit whenever you like, for as long as the site
> exists — not just the year you graduate.

### 4.4 Home — how it works

> **How it works**
>
> 1. Sign in with your Google account.
> 2. Create your page — or claim the one already there, if your class has been added.
> 3. An admin approves it once.
> 4. Edit it whenever you like. It stays.

Step 2 is the change that matters. The current copy assumes a first-time submission; a
graduate whose class was bulk-added needs to be told to *claim*, not create, or they will
make a duplicate.

### 4.5 Yearbook

| Element | Copy |
|---|---|
| Title (no filters) | Yearbook |
| Title (department only) | `{department}` |
| Title (year only) | Class of `{classYear}` |
| Title (both) | `{department}`, Class of `{classYear}` |
| Subtitle | `{campus}` · Faculty of Engineering · Al-Azhar University |
| Campus tabs | `Boys` / `Girls` |
| Search placeholder | Search by name… |
| Filter button | Filters |
| Filter groups | Department · Class year · Track |
| Clear filters | Clear all |
| Result count | `{n}` people |

**Empty states — the ones nobody writes and everybody sees:**

| Situation | Copy |
|---|---|
| Filters match nobody | No one matches these filters. Try widening the class year or clearing a department. |
| Search matches nobody | No one by that name — on this campus, at least. Check the other campus tab. |
| A department has no one yet | No one from `{department}` has joined yet. If that's your department, you'd be the first. |
| Data still loading | Loading… |
| Data failed to load | Couldn't load the yearbook just now. Refresh in a moment. |

### 4.6 Projects

| Element | Copy |
|---|---|
| Title | Graduation projects |
| Title (scoped) | `{department}` graduation projects, `{classYear}` |
| Subtitle | Built by the students and graduates of Al-Azhar Engineering. |
| Search placeholder | Search projects… |
| Empty | No projects match these filters yet. |
| No projects in a department | No projects from `{department}` yet. |
| Card: no thesis | *(render nothing — no badge, no gap, no placeholder)* |
| Card: thesis available | 📄 Thesis book |
| Team label | Team |
| Team label (one) | By |
| Supervisor | Supervised by `{name}` |

### 4.7 Profile

| Element | Copy |
|---|---|
| Tabs | About · Graduation project |
| No tracks | — *(hide the section entirely)* |
| No project, viewer is a stranger | No graduation project on record. |
| No project, viewer is the owner | Your graduation project isn't here yet. Projects are added by an admin — message them with your project name and team and it'll be added, then you can edit it yourself. |
| No project, viewer is admin | No project for `{name}` yet. `[+ Add graduation project]` |
| Loading projects | Checking for a graduation project… |
| Back button | Back |
| Own profile | `[Edit my page]` |

The owner-facing empty state is the one people actually read, and it must say what to do
next, not just what is absent.

### 4.8 Portal / submission

| Element | Copy |
|---|---|
| Signed out | Sign in with Google to create or claim your page. |
| Create heading | Create your page |
| Claim heading | Is this you? |
| Claim body | We already have a card for **`{name}`** — `{department}`, Class of `{classYear}`. Claim it and it becomes yours to edit. |
| Edit heading | Edit your page |
| Pending badge | Waiting for approval |
| Approved badge | Live |
| Submit (new) | Submit for approval |
| Submit (edit) | Save changes |
| After submit | Sent. An admin will review it — you'll see it on the site once it's approved. |
| Campus field label | Campus |
| Department field label | Department |
| Class year field label | Class year |
| Class year help | The year you graduated, or expect to. |
| Photo help | A clear photo of your face. It gets resized automatically — upload whatever you have. |

**Validation messages** — say what to do, not what went wrong:

| Instead of | Write |
|---|---|
| Name is required. | Add your full name. |
| Please select a department. | Pick your department. |
| Class Year must be exactly 4 digits. | Class year should be four digits — 2026, not 26. |
| LinkedIn URL doesn't look valid. | That LinkedIn link doesn't look right. Paste the full URL. |
| At least one Track is required. | Pick at least one track. |

### 4.9 Admin

| Element | Copy |
|---|---|
| Panel title | Approvals |
| Empty | Nothing waiting. |
| Approve | Publish |
| Reject | Reject |
| Approve confirmation | Published. It appears on the site within a few minutes. |
| Archive department | Archive `{name}`? `{n}` people and `{m}` projects already use it — they keep working. New submissions won't be able to pick it. |

### 4.10 Footer

> **Azhar Engineers** — the people and projects of Al-Azhar Engineering.
> Faculty of Engineering, Al-Azhar University · Cairo
> Not an official university publication. Built and maintained by students.

That last line matters legally and reputationally. This is not an Al-Azhar product, and it
should never be mistaken for one.

---

## 5. Titles, meta and link previews

Link previews are how this site actually spreads, so these are functional, not decoration.

| Route | `<title>` |
|---|---|
| `/` | Azhar Engineers — the people and projects of Al-Azhar Engineering |
| `/yearbook/boys` | Yearbook · Boys · Al-Azhar Engineering |
| `/yearbook/boys?dept=ece&year=2026` | Electronics & Communications, Class of 2026 · Boys · Al-Azhar Engineering |
| `/projects/girls?dept=arch` | Architecture graduation projects · Girls · Al-Azhar Engineering |
| `/profile/{id}` | `{name}` — `{department}`, Class of `{classYear}` · Azhar Engineers |
| `/project/{id}` | `{project name}` — `{department}` graduation project, `{classYear}` |

**Meta description (home):**
> A permanent record of the students and graduates of Al-Azhar University's Faculty of
> Engineering — every department, every class year — and the graduation projects they built.

**OG description (profile):**
> `{name}` — `{department}`, Class of `{classYear}`, Faculty of Engineering, Al-Azhar
> University.

**OG description (project):**
> `{project name}` — a graduation project by `{n}` students of `{department}`,
> Class of `{classYear}`.

Also update, because they are currently hardcoded to one cohort: `og:site_name`,
`og:image:alt`, `twitter:title`, `twitter:description`, `<link rel="canonical">`, and the
R2 CORS `AllowedOrigins` list in `THESIS_UPLOAD_SPEC.md` if the deployment address changes.

The OG image needs remaking too — the current one says *Class of 2026*.

---

## 6. Language — a decision to make, not a blocker

The copy above is English, matching the current site and the department names.

English is the right primary: the department names are English, it is the academic language
of the faculty, and it is what a recruiter reading a profile expects.

But most users think in Arabic, and the empty states and help text in §4.5–§4.8 are exactly
where Arabic would help most. The department records already carry `nameAr`
(`FACULTY_SCOPE_SPEC` §3.2), so half the data work is done.

**Recommendation:** ship English now, but §3's copy module makes Arabic a second export
rather than a rewrite — so build it that way even if Arabic never happens. If it does, the
work is a translation pass and a toggle, not a project.

Do not attempt bilingual copy in the same string. `Yearbook / الكتاب السنوي` on one line
reads as unfinished, not as inclusive.

---

## 7. Phases

| Phase | Deliverable |
|---|---|
| **1** | Extract every user-facing string from `index.html`, `script.js`, `portal.js` into `copy.js`. **No wording changes** — a pure move, so any visual diff is a bug. Site looks identical. |
| **2** | Rewrite the strings per §4. Scope-dependent ones become functions. Product rename. |
| **3** | Titles, meta, OG tags, new OG image, canonical URLs, sitemap. |
| **4** | Verification per §8 — the grep, the 2019 test, the screenshot pass. |

Phase 1 separate from phase 2 is deliberate. Moving and rewriting at once makes it
impossible to tell a typo from a lost string.

---

## 8. Acceptance checklist

- [ ] `grep -rn "EECE\|Class of 2026\|Electronics\|Communication\|your class\|your classmates"` over all templates and source returns nothing outside `copy.js` scope functions and seeded department data.
- [ ] No user-facing string names a department, year or campus except where it describes the scope being viewed.
- [ ] Every sentence on the home page passes the 2019 test (§2).
- [ ] The home page states both halves of the mission — the people **and** the projects — and mentions graduates explicitly, not only current students.
- [ ] A signed-out visitor is told they can claim an existing page, not only create a new one.
- [ ] Every empty state in §4.5–§4.9 is implemented and says what to do next, not only what is missing.
- [ ] Every validation message tells the user what to do.
- [ ] No `university` or `faculty` label appears on any filter or form.
- [ ] The footer states the site is not an official university publication.
- [ ] Titles and OG tags are generated per scope; sharing `/projects/girls?dept=arch` produces a preview naming that scope.
- [ ] The OG image no longer says *Class of 2026*.
- [ ] All strings live in `copy.js`; no user-facing text remains in `index.html`.
- [ ] Screenshots of home, yearbook, a profile and a project reviewed side by side with the old ones — nothing lost in the extraction.
