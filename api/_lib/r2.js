// R2 helpers for the thesis staging area.
//
// R2 here is a BUFFER, not storage. A file lives under staging/thesis/ for
// hours at most: long enough for an admin to approve it and for both archives
// to accept it, then it is deleted. Nothing on this site ever serves a thesis
// from R2.
//
// Credentials and client construction are copied from api/upload.js on purpose
// — same env vars, same cached-client shape.

const {
  S3Client, PutObjectCommand, GetObjectCommand,
  DeleteObjectCommand, HeadObjectCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const STAGING_PREFIX = 'staging/thesis/';
const BUCKET = () => process.env.R2_BUCKET_NAME || 'eece-azhar-images';

let s3Client = null;

function getS3Client() {
  if (s3Client) return s3Client;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) {
    throw new Error('Missing Cloudflare R2 credentials in environment variables');
  }
  s3Client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
    // Cloudflare's recommended setting for R2. Since @aws-sdk/client-s3 3.729
    // the flexible-checksums middleware is on by default, and on a PRESIGNED
    // PutObject it has no body to hash — so it signs the CRC32 of zero bytes
    // (x-amz-checksum-crc32=AAAAAA==) into the URL's query string. R2 tolerates
    // that today (measured: a 7 MB PUT against such a URL returns 200), which
    // is precisely why it is worth turning off before it stops tolerating it —
    // the day it doesn't, every book upload breaks and the browser reports it
    // as an unexplained network failure.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return s3Client;
}

// A presigned PUT the browser uploads to directly. This is the whole reason
// the 4.5 MB Vercel body limit never applies: the file goes browser → R2 and
// never passes through a function.
//
// ContentType is pinned into the signature, so the browser cannot upload
// something else under a URL we issued for a PDF. signableHeaders is what does
// the pinning — without it the presigner signs `host` alone and the ContentType
// on the command is merely a hint the client is free to ignore. The uploader
// therefore MUST send exactly `Content-Type: application/pdf`, or R2 answers 403.
async function presignPut(key, { expiresIn = 600 } = {}) {
  const cmd = new PutObjectCommand({
    Bucket: BUCKET(), Key: key, ContentType: 'application/pdf',
  });
  return getSignedUrl(getS3Client(), cmd, {
    expiresIn,
    signableHeaders: new Set(['content-type']),
  });
}

// A short-lived GET so the admin can read the PDF before approving it.
// Deliberately brief — this link is the only way to see an unapproved book.
async function presignGet(key, { expiresIn = 900 } = {}) {
  const cmd = new GetObjectCommand({ Bucket: BUCKET(), Key: key });
  return getSignedUrl(getS3Client(), cmd, { expiresIn });
}

// Real size + type, straight from R2. The client's claimed size in /sign is a
// hint for fast feedback; THIS is the number that gets enforced.
async function head(key) {
  const out = await getS3Client().send(
    new HeadObjectCommand({ Bucket: BUCKET(), Key: key })
  );
  return { size: out.ContentLength || 0, contentType: out.ContentType || '' };
}

// First N bytes only — a ranged GET, so validating a 90 MB file costs 5 bytes
// of transfer instead of 90 MB.
async function readHeadBytes(key, n = 8) {
  const out = await getS3Client().send(
    new GetObjectCommand({ Bucket: BUCKET(), Key: key, Range: `bytes=0-${n - 1}` })
  );
  const chunks = [];
  for await (const c of out.Body) chunks.push(c);
  return Buffer.concat(chunks);
}

// A readable stream of the object, for piping into an archive upload.
// Streamed, never buffered: a 100 MB Buffer in a serverless function is a good
// way to hit the memory ceiling.
async function getStream(key) {
  const out = await getS3Client().send(
    new GetObjectCommand({ Bucket: BUCKET(), Key: key })
  );
  return { body: out.Body, size: out.ContentLength || 0 };
}

async function del(key) {
  await getS3Client().send(new DeleteObjectCommand({ Bucket: BUCKET(), Key: key }));
}

// %PDF- is the PDF magic number. Checking the extension proves nothing: an
// attacker renames anything to .pdf in one second. This reads what the bytes
// actually are.
function looksLikePdf(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-';
}

// Guard against a caller reaching outside the staging area. Every endpoint that
// accepts an r2Key from the client MUST run this — otherwise a crafted key
// could point a delete at a student's profile photo.
function isStagingKey(key) {
  return typeof key === 'string'
    && key.startsWith(STAGING_PREFIX)
    && !key.includes('..')
    && /^staging\/thesis\/[a-f0-9-]{36}\.pdf$/.test(key);
}

module.exports = {
  STAGING_PREFIX, presignPut, presignGet, head, readHeadBytes,
  getStream, del, looksLikePdf, isStagingKey,
};
