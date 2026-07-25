// All user-facing strings — content-plan.md §3-4. Scope-dependent copy is a
// function, never a constant, so a stray "Class of 2026" has nowhere to hide
// (content-plan.md §2's scope rule + §7 phase 1's reason for this file existing).
// Every string here already passed the "2019 test" (§2.1): would a Civil
// Engineering graduate from 2019, girls' campus, still feel addressed by it?

export interface CohortScopeLabel {
  department?: string;
  classYear?: string;
}

export const COPY = {
  site: {
    name: "Azhar Engineers",
    tagline: "The people and projects of Al-Azhar Engineering.",
  },

  home: {
    heroTitle: "Al-Azhar Engineering, class by class",
    heroSubtitle:
      "A permanent record of the students and graduates of the Faculty of Engineering — every department, every year, both campuses — and the graduation projects they built.",
    ctaYearbook: "Browse the yearbook",
    ctaProjects: "See the projects",
    signedOutLine: "Graduated already? Your class may be here. Sign in and claim your page.",
    cards: {
      yearbook: {
        icon: "📷",
        title: "The yearbook",
        body: "Browse by campus, department and class year. Find the people you graduated with — or the senior already working in the field you're heading into.",
      },
      projects: {
        icon: "🚀",
        title: "Graduation projects",
        body: "Every project, its team, and its thesis book. What one class built stays here for the next one to read.",
      },
      profile: {
        icon: "👤",
        title: "Your page",
        body: "Photo, tracks, skills, links. Yours to edit whenever you like, for as long as the site exists — not just the year you graduate.",
      },
    },
    howItWorks: {
      title: "How it works",
      steps: [
        "Sign in with your Google account.",
        "Create your page — or claim the one already there, if your class has been added.",
        "An admin approves it once.",
        "Edit it whenever you like. It stays.",
      ],
    },
  },

  yearbook: {
    title: ({ department, classYear }: CohortScopeLabel) =>
      department && classYear
        ? `${department}, Class of ${classYear}`
        : department
          ? department
          : classYear
            ? `Class of ${classYear}`
            : "Yearbook",
    subtitle: (campus: string) => `${campus} · Faculty of Engineering · Al-Azhar University`,
    campusTabs: { boys: "Boys", girls: "Girls" },
    searchPlaceholder: "Search by name…",
    filterButton: "Filters",
    filterGroups: "Department · Class year · Track",
    clearFilters: "Clear all",
    resultCount: (n: number) => `${n} ${n === 1 ? "person" : "people"}`,
    empty: {
      filtersNoMatch: "No one matches these filters. Try widening the class year or clearing a department.",
      searchNoMatch: "No one by that name — on this campus, at least. Check the other campus tab.",
      deptEmpty: (department: string) =>
        `No one from ${department} has joined yet. If that's your department, you'd be the first.`,
      loading: "Loading…",
      loadFailed: "Couldn't load the yearbook just now. Refresh in a moment.",
    },
  },

  projects: {
    title: "Graduation projects",
    titleScoped: (department: string, classYear: string) => `${department} graduation projects, ${classYear}`,
    subtitle: "Built by the students and graduates of Al-Azhar Engineering.",
    searchPlaceholder: "Search projects…",
    empty: "No projects match these filters yet.",
    emptyDept: (department: string) => `No projects from ${department} yet.`,
    thesisBadge: "📄 Thesis book",
    teamLabel: "Team",
    teamLabelOne: "By",
    supervisor: (name: string) => `Supervised by ${name}`,
  },

  profile: {
    tabs: { about: "About", project: "Graduation project" },
    noTracks: null, // hide the section entirely — no string to render
    noProjectStranger: "No graduation project on record.",
    noProjectOwner:
      "Your graduation project isn't here yet. Projects are added by an admin — message them with your project name and team and it'll be added, then you can edit it yourself.",
    noProjectAdmin: (name: string) => `No project for ${name} yet.`,
    addProjectButton: "+ Add graduation project",
    loadingProjects: "Checking for a graduation project…",
    back: "Back",
    editMyPage: "Edit my page",
  },

  portal: {
    signedOut: "Sign in with Google to create or claim your page.",
    createHeading: "Create your page",
    claimHeading: "Is this you?",
    claimBody: (name: string, department: string, classYear: string) =>
      `We already have a card for ${name} — ${department}, Class of ${classYear}. Claim it and it becomes yours to edit.`,
    editHeading: "Edit your page",
    pendingBadge: "Waiting for approval",
    approvedBadge: "Live",
    submitNew: "Submit for approval",
    submitEdit: "Save changes",
    afterSubmit: "Sent. An admin will review it — you'll see it on the site once it's approved.",
    campusLabel: "Campus",
    departmentLabel: "Department",
    classYearLabel: "Class year",
    classYearHelp: "The year you graduated, or expect to.",
    photoHelp: "A clear photo of your face. It gets resized automatically — upload whatever you have.",
    validation: {
      nameRequired: "Add your full name.",
      departmentRequired: "Pick your department.",
      classYearInvalid: "Class year should be four digits — 2026, not 26.",
      linkedinInvalid: "That LinkedIn link doesn't look right. Paste the full URL.",
      tracksRequired: "Pick at least one track.",
    },
    retryAfterQuotaError: "That didn't go through — your details are still here. Try again in a moment.",
  },

  admin: {
    panelTitle: "Approvals",
    empty: "Nothing waiting.",
    approve: "Publish",
    reject: "Reject",
    approveConfirmation: "Published. It appears on the site within a few minutes.",
    archiveDepartment: (name: string, n: number, m: number) =>
      `Archive ${name}? ${n} people and ${m} projects already use it — they keep working. New submissions won't be able to pick it.`,
    documents: {
      panelTitle: "Books & proposals that need attention",
      preview: "Preview",
      retry: "Retry",
      reject: "Reject",
    },
  },

  thesis: {
    label: { thesis: "book", proposal: "proposal" },
    none: {
      title: "Upload the project book (PDF)",
      hint: "Max 100 MB · PDF only · Published to Zenodo (with a DOI) and Internet Archive — not stored on our server.",
      browse: "Browse",
      newProjectHint: "You can add the book now or any time later.",
    },
    sizeWarning: "That file is large — compressing it first makes it easier for classmates to download.",
    uploading: "Uploading…",
    pending: "Waiting to publish",
    publishing: "Publishing…",
    published: "Published ✓",
    partial: "Published — mirror pending",
    failed: "Publish failed",
    replace: "Replace",
    cancel: "Cancel",
    nudge: {
      title: "This project has no book yet.",
      body: "Adding the final report gives it a DOI, makes it citable, and preserves it for the students after you.",
    },
  },

  footer: {
    line1: `Azhar Engineers — the people and projects of Al-Azhar Engineering.`,
    line2: "Faculty of Engineering, Al-Azhar University · Cairo",
    line3: "Not an official university publication. Built and maintained by students.",
  },

  errors: {
    generic: "Something went wrong. Try again in a moment.",
    signInRequired: "Sign in to continue.",
    notFound: "That page doesn't exist.",
  },

  meta: {
    homeTitle: "Azhar Engineers — the people and projects of Al-Azhar Engineering",
    homeDescription:
      "A permanent record of the students and graduates of Al-Azhar University's Faculty of Engineering — every department, every class year — and the graduation projects they built.",
    yearbookTitle: (campus: string) => `Yearbook · ${campus} · Al-Azhar Engineering`,
    yearbookScopedTitle: (department: string, classYear: string, campus: string) =>
      `${department}, Class of ${classYear} · ${campus} · Al-Azhar Engineering`,
    projectsTitle: (campus: string) => `Graduation projects · ${campus} · Al-Azhar Engineering`,
    projectsScopedTitle: (department: string, campus: string) =>
      `${department} graduation projects · ${campus} · Al-Azhar Engineering`,
    profileTitle: (name: string, department: string, classYear: string) =>
      `${name} — ${department}, Class of ${classYear} · Azhar Engineers`,
    profileOgDescription: (name: string, department: string, classYear: string) =>
      `${name} — ${department}, Class of ${classYear}, Faculty of Engineering, Al-Azhar University.`,
    projectTitle: (name: string, department: string, classYear: string) =>
      `${name} — ${department} graduation project, ${classYear}`,
    projectOgDescription: (name: string, n: number, department: string, classYear: string) =>
      `${name} — a graduation project by ${n} student${n === 1 ? "" : "s"} of ${department}, Class of ${classYear}.`,
  },
} as const;
