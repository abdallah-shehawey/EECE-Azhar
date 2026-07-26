import "server-only";

import { S3Client } from "@aws-sdk/client-s3";
import { env } from "@/lib/env.server";

let client: S3Client | undefined;

// Firestore and R2 are configured independently, so a dev server can end up
// pointed at the Firestore EMULATOR while still holding the PRODUCTION R2
// credentials. In that state one press of "Publish now" rebuilds the real
// bucket's manifest and shards out of fixture data — the public site then
// serves seeded test students until someone notices and runs `publish:all`.
// (This is not hypothetical: it happened once while verifying the admin flow
// against the emulator, and cost a full production republish to undo. Same
// failure family as the seed contamination that scripts/lib/force-emulator-env
// exists to prevent.)
//
// So: emulator Firestore may only ever talk to a dev bucket.
function assertBucketMatchesDatabase(): void {
  if (!env.useFirebaseEmulator) return;
  if (/-dev$/.test(env.r2.bucketName)) return;
  throw new Error(
    `Refusing to use R2 bucket "${env.r2.bucketName}" while Firestore points at the emulator. ` +
      "Point R2_BUCKET_NAME at a dev bucket (name it *-dev), or turn USE_FIREBASE_EMULATOR off."
  );
}

export function r2Client(): S3Client {
  assertBucketMatchesDatabase();
  if (client) return client;
  client = new S3Client({
    region: "auto",
    endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.r2.accessKeyId,
      secretAccessKey: env.r2.secretAccessKey,
    },
  });
  return client;
}

export const R2_BUCKET = env.r2.bucketName;

export { R2_KEYS } from "./r2-keys";
