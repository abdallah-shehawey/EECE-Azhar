import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored third-party, shipped as-is and never edited here. Linting a
    // minified bundle produced 34 of the repo's 84 warnings — all noise.
    "public/vendor/**",
    // Local, gitignored safety copies of production data (see .gitignore).
    // Some are .js, so eslint was reporting on files that aren't in the repo.
    "scripts/backup/**",
  ]),

  // The one-off migration/backfill scripts are plain CommonJS run directly
  // with `node`, not part of any build. Every one of them has already been
  // executed against the real database — they are a record of what was done,
  // so rewriting them to ESM would edit history to satisfy a linter and risk
  // making a script that no longer matches the migration it performed.
  // Turning off just the module-syntax rule keeps every other rule (unused
  // vars, shadowing, etc.) live on them.
  {
    files: ["scripts/**/*.js", "sort_students.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
