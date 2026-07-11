// Serverless function: upload a photo to Cloudflare R2.
// CommonJS — the project's package.json has no "type": "module",
// and the existing node scripts (sort_students.js, scripts/migrate.js) are CJS too.
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

// The web API key of the site's own Firebase project — public by design (it
// ships in portal.js); here it only scopes token verification to THIS project,
// so a token minted by some other Firebase app is rejected.
const FIREBASE_API_KEY = 'AIzaSyCvR7PmDavZsOgEdDcBQRcmIBvb1tgVP88';

// Writes and deletes are for signed-in members only. Anyone on the internet
// could otherwise PUT arbitrary objects into the bucket or delete every
// student's photo with a single unauthenticated DELETE. The client sends its
// Firebase ID token as a Bearer header; identitytoolkit's accounts:lookup
// validates it (signature + expiry + audience) without needing firebase-admin.
async function verifyUser(req) {
  const header = req.headers.authorization || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!idToken) return null;
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!r.ok) return null;
    const data = await r.json();
    const user = data.users && data.users[0];
    return user ? { uid: user.localId, email: user.email || '' } : null;
  } catch {
    return null;
  }
}

// Cache the S3 client across warm invocations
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
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });

  return s3Client;
}

const config = {
  api: { bodyParser: { sizeLimit: '8mb' } },
};

async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();

  if (req.method !== 'POST' && req.method !== 'DELETE') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const user = await verifyUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in required' });

  // DELETE — remove a now-unused object (e.g. the old photo after a replacement
  // is uploaded), so stale images don't pile up in the bucket.
  if (req.method === 'DELETE') {
    try {
      const key = (req.body && req.body.filename) || (req.query && req.query.filename);
      if (!key) return res.status(400).json({ error: 'Missing filename' });
      const bucketName = process.env.R2_BUCKET_NAME || 'eece-azhar-images';
      await getS3Client().send(new DeleteObjectCommand({ Bucket: bucketName, Key: key }));
      return res.status(200).json({ success: true, deleted: key });
    } catch (error) {
      console.error('R2 delete error:', error.message);
      return res.status(500).json({ success: false, error: error.message });
    }
  }

  try {
    const { fileBase64, filename, mimeType } = req.body;

    if (!fileBase64 || !filename) {
      return res.status(400).json({ error: 'Missing fileBase64 or filename' });
    }

    const bucketName = process.env.R2_BUCKET_NAME || 'eece-azhar-images';
    const s3 = getS3Client();

    const buffer = Buffer.from(fileBase64, 'base64');

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: filename,
      Body: buffer,
      ContentType: mimeType || 'image/webp',
    });

    await s3.send(command);

    res.status(200).json({
      success: true,
      fileId: filename,
      fileName: filename,
    });
  } catch (error) {
    console.error('R2 upload error:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
}

module.exports = handler;
module.exports.config = config;
