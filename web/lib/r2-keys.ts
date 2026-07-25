// R2 key layout — Rewrite-architecture-plan.md §5.1. Pure string templates,
// no secrets, so this is safe to import from anywhere (app code, API
// routes, or standalone scripts) unlike lib/r2.server.ts's client.
export const R2_KEYS = {
  manifest: "manifest.json",
  index: (gender: string, classYear: string, deptId: string) =>
    `index/${gender}/${classYear}/${deptId}.json`,
  projects: (gender: string, classYear: string, deptId: string) =>
    `projects/${gender}/${classYear}/${deptId}.json`,
  search: (gender: string) => `search/${gender}.json`,
  imgThumb: (id: string) => `img/${id}/thumb.webp`,
  imgFull: (id: string) => `img/${id}/full.webp`,
  stagingThesis: (filename: string) => `staging/thesis/${filename}`,
} as const;
