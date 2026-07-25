/**
 * CLI entry point for the publish pipeline (§5). `npm run publish:all` is
 * the recovery path — a full manifest + shard rebuild, safe to run any
 * time. Pass --scope='{"gender":"male","classYear":"2026","department":"ece"}'
 * to republish one cohort instead.
 */
import { adminDb } from "./lib/firebase-admin";
import { r2Client, R2_BUCKET } from "./lib/r2";
import { runPublish } from "../lib/publish/build";
import type { CohortScope } from "../lib/manifest";

async function main() {
  const scopeArg = process.argv.find((a) => a.startsWith("--scope="));
  const raw = scopeArg ? scopeArg.slice("--scope=".length) : "all";
  const scope: CohortScope[] | "all" = raw === "all" ? "all" : [JSON.parse(raw) as CohortScope];

  console.log(`Publishing: ${scope === "all" ? "all (full rebuild)" : JSON.stringify(scope[0])}`);

  const result = await runPublish({ db: adminDb, r2: r2Client(), bucket: R2_BUCKET }, scope);

  console.log(`\nProcessed ${result.scopesProcessed.length} scope(s).`);
  if (result.scopesSkipped.length) {
    console.log("Skipped:");
    for (const s of result.scopesSkipped) console.log(`  ${JSON.stringify(s.scope)}: ${s.reason}`);
  }
  console.log("\nManifest cohorts:");
  console.log(JSON.stringify(result.manifest.cohorts, null, 2));
  console.log(`\nmanifest.json + ${result.scopesProcessed.length * 2} shard file(s) written to R2.`);
}

main().catch((err) => {
  console.error("Publish failed:", err);
  process.exitCode = 1;
});
