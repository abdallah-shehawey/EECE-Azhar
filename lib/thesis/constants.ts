// Shared by every thesis/proposal route — THESIS_UPLOAD_SPEC.md §3.
export const MAX_BYTES = 100 * 1024 * 1024; // 100 MB
export const MIN_BYTES = 50 * 1024; // 50 KB — catches empty/truncated files
export const SIGN_URL_TTL = 600; // 10 minutes
export const PREVIEW_URL_TTL = 900; // 15 minutes

export const LICENSES = new Set(["CC BY 4.0", "CC BY-NC 4.0", "CC BY-SA 4.0", "All rights reserved"]);

/* The documents a project can carry, one entry each. `thesis` (the book) is
 * the one the feature was built for; `proposal` and `presentation` are the
 * extras a team chooses between when it adds a second document — the choice
 * is offered in the editor (public/thesis-upload.js), and a project that adds
 * both simply ends up with all three.
 *
 * Everything the two archives need in order to describe a kind lives here, so
 * a fourth document is one entry rather than a hunt through the publishers.
 * `iaTitleSuffix` is separate because x-archive-meta-* headers must be plain
 * ASCII — an em dash there gets the whole title dropped
 * (lib/thesis/archive.server.ts:metaHeader).
 */
export const KIND_META = {
  thesis: {
    label: "book",
    titleSuffix: "",
    iaTitleSuffix: "",
    descPrefix: "",
    keyword: "thesis",
    iaSuffix: "",
    zenodo: { upload_type: "publication", publication_type: "thesis" },
  },
  proposal: {
    label: "proposal",
    titleSuffix: " — Project proposal",
    iaTitleSuffix: " - Project proposal",
    descPrefix: "Project proposal. ",
    keyword: "proposal",
    iaSuffix: "-proposal",
    zenodo: { upload_type: "publication", publication_type: "proposal" },
  },
  presentation: {
    label: "presentation",
    titleSuffix: " — Project presentation",
    iaTitleSuffix: " - Project presentation",
    descPrefix: "Project presentation. ",
    keyword: "presentation",
    iaSuffix: "-presentation",
    // Zenodo has no "presentation" publication_type — presentation is an
    // upload_type of its own, and sending publication_type alongside it is
    // rejected outright.
    zenodo: { upload_type: "presentation" },
  },
} as const;

export type ThesisKind = keyof typeof KIND_META;

export const KIND_LIST = Object.keys(KIND_META) as ThesisKind[];

export const KIND_LABEL = {
  thesis: KIND_META.thesis.label,
  proposal: KIND_META.proposal.label,
  presentation: KIND_META.presentation.label,
} as const;

/* The same three documents, named for a reader who has no context — an admin
 * notification saying "a book was uploaded" doesn't say a book of what. Used
 * in emails; KIND_LABEL stays the in-app short form, where the surrounding
 * project card supplies the context this spells out. */
export const KIND_NOUN = {
  thesis: "project book",
  proposal: "project proposal",
  presentation: "project presentation",
} as const;

export function asKind(k: unknown): ThesisKind {
  return k === "proposal" || k === "presentation" ? k : "thesis";
}

// Keeps a readable display name but strips anything that could cause trouble
// downstream — path separators, control characters, absurd length. The UI
// escapes it too; this is belt-and-braces.
export function safeDisplayName(name: unknown): string {
  return (
    String(name || "thesis.pdf")
      .replace(/[\\/\x00-\x1f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120) || "thesis.pdf"
  );
}
