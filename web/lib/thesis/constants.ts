// Shared by every thesis/proposal route — THESIS_UPLOAD_SPEC.md §3.
export const MAX_BYTES = 100 * 1024 * 1024; // 100 MB
export const MIN_BYTES = 50 * 1024; // 50 KB — catches empty/truncated files
export const SIGN_URL_TTL = 600; // 10 minutes
export const PREVIEW_URL_TTL = 900; // 15 minutes

export const LICENSES = new Set(["CC BY 4.0", "CC BY-NC 4.0", "CC BY-SA 4.0", "All rights reserved"]);

export const KIND_LABEL = { thesis: "book", proposal: "proposal" } as const;
export type ThesisKind = keyof typeof KIND_LABEL;

export function asKind(k: unknown): ThesisKind {
  return k === "proposal" ? "proposal" : "thesis";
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
