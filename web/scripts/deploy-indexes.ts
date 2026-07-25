/**
 * Applies firestore.indexes.json against the real project via the Firestore
 * Admin API. Exists only because this environment has no authenticated
 * `firebase` CLI (`firebase deploy --only firestore:indexes` needs
 * `firebase login`) — otherwise that would be the normal path. Reads the
 * SAME file the CLI would, so the index definitions still live in git as
 * the source of truth, not a one-off console click.
 *
 *   npm run deploy:indexes
 *
 * Needs the service account to hold the Firestore/Datastore Index Admin
 * role — the default Firebase Admin SDK service account on this project
 * does NOT have it (verified: createIndex returns 7 PERMISSION_DENIED).
 * Until that's granted in IAM, apply firestore.indexes.json by hand instead
 * — Firebase Console -> Firestore -> Indexes -> Create index, using the
 * fields listed there.
 */
import fs from "node:fs";
import path from "node:path";
import { v1 } from "@google-cloud/firestore";
import { scriptEnv } from "./lib/env";

interface IndexField {
  fieldPath: string;
  order: "ASCENDING" | "DESCENDING";
}
interface IndexDef {
  collectionGroup: string;
  queryScope: string;
  fields: IndexField[];
}

async function main() {
  const raw = fs.readFileSync(path.join(__dirname, "..", "firestore.indexes.json"), "utf8");
  const { indexes } = JSON.parse(raw) as { indexes: IndexDef[] };

  const client = new v1.FirestoreAdminClient({
    projectId: scriptEnv.firebaseAdmin.projectId,
    credentials: {
      client_email: scriptEnv.firebaseAdmin.clientEmail,
      private_key: scriptEnv.firebaseAdmin.privateKey,
    },
  });

  for (const def of indexes) {
    const parent = client.collectionGroupPath(
      scriptEnv.firebaseAdmin.projectId,
      "(default)",
      def.collectionGroup
    );

    const existing = await client.listIndexes({ parent });
    const already = existing[0].some(
      (idx) =>
        idx.fields?.length === def.fields.length + 1 && // Firestore appends __name__ implicitly
        def.fields.every(
          (f, i) => idx.fields?.[i]?.fieldPath === f.fieldPath && idx.fields?.[i]?.order === f.order
        )
    );
    if (already) {
      console.log(`SKIP  ${def.collectionGroup}: already exists`);
      continue;
    }

    console.log(`CREATE ${def.collectionGroup}: ${def.fields.map((f) => `${f.fieldPath} ${f.order}`).join(", ")}`);
    const [operation] = await client.createIndex({
      parent,
      index: {
        queryScope: def.queryScope as "COLLECTION",
        fields: def.fields.map((f) => ({ fieldPath: f.fieldPath, order: f.order })),
      },
    });
    console.log(`  building (operation: ${operation.name}) — this can take a few minutes.`);
  }

  console.log("\nDone. Run again in a bit if you want to confirm they finished building.");
}

main().catch((err) => {
  console.error("deploy-indexes failed:", err);
  process.exitCode = 1;
});
