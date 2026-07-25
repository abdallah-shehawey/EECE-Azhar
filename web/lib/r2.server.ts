import "server-only";

import { S3Client } from "@aws-sdk/client-s3";
import { env } from "@/lib/env.server";

let client: S3Client | undefined;

export function r2Client(): S3Client {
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
