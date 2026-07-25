// Shared by every card/detail component that renders an R2-hosted photo —
// one place for the "is this already a full URL, or a bucket-relative key"
// branch instead of it drifting between StudentCard, ProfileView, etc.
export function r2PhotoUrl(photo?: string): string | null {
  if (!photo) return null;
  if (photo.startsWith("http")) return photo;
  const base = process.env.NEXT_PUBLIC_R2_PUBLIC_BASE?.replace(/\/$/, "");
  return base ? `${base}/${photo}` : null;
}

export function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
}
