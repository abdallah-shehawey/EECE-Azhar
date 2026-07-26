// R2 client for standalone scripts. Mirrors lib/r2.server.ts (which is
// server-only-guarded and can't be imported here — see scripts/lib/env.ts).
import { S3Client } from "@aws-sdk/client-s3";
import { scriptEnv } from "./env";

let client: S3Client | undefined;

// Same guard as lib/r2.server.ts: a script running against the Firestore
// emulator must not be able to rewrite the PRODUCTION bucket out of fixture
// data. See that file for the incident this prevents.
function assertBucketMatchesDatabase(): void {
  if (!scriptEnv.useFirebaseEmulator) return;
  if (/-dev$/.test(scriptEnv.r2.bucketName)) return;
  throw new Error(
    `Refusing to use R2 bucket "${scriptEnv.r2.bucketName}" while Firestore points at the emulator. ` +
      "Point R2_BUCKET_NAME at a dev bucket (name it *-dev), or turn USE_FIREBASE_EMULATOR off."
  );
}

export function r2Client(): S3Client {
  assertBucketMatchesDatabase();
  if (client) return client;
  client = new S3Client({
    region: "auto",
    endpoint: `https://${scriptEnv.r2.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: scriptEnv.r2.accessKeyId,
      secretAccessKey: scriptEnv.r2.secretAccessKey,
    },
  });
  return client;
}

export const R2_BUCKET = scriptEnv.r2.bucketName;
