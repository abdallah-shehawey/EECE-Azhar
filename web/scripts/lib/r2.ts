// R2 client for standalone scripts. Mirrors lib/r2.server.ts (which is
// server-only-guarded and can't be imported here — see scripts/lib/env.ts).
import { S3Client } from "@aws-sdk/client-s3";
import { scriptEnv } from "./env";

let client: S3Client | undefined;

export function r2Client(): S3Client {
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
