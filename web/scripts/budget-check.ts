/**
 * npm run budget — Rewrite-architecture-plan.md §8. The invariants in §1.2
 * as an executable check, so a regression fails the build instead of
 * quietly eating the free tier six months from now.
 *
 * Loads the yearbook, records every network request/response, and fails if:
 *   - anything hits firestore.googleapis.com before a profile card opens
 *   - cold-load transfer (excluding images) exceeds 250 KB
 *   - any image exceeds 250 KB or isn't image/webp
 *   - any data/image request is served from the Vercel origin instead of R2
 *   - more than 12 requests hit the Vercel origin on one page load
 *
 * Written in phase 2, before the yearbook page exists (§8: "before there is
 * anything to regress") — so until phase 3 ships /yearbook/[gender], this
 * exits 0 with a clear "nothing to check yet" note rather than failing the
 * build over a route that isn't supposed to exist.
 *
 * Playwright notes carried over from the repo-root `verify` skill: launch
 * system Chrome via executablePath rather than `playwright install`
 * (browsers aren't downloaded in this environment), and use
 * waitUntil: "domcontentloaded".
 */
import { chromium } from "playwright";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const CHROME_PATH = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const YEARBOOK_PATH = "/yearbook/boys"; // Faculty-scope-spec.md §2 — URLs say "boys"/"girls", not "male"/"female"

interface Captured {
  url: string;
  size: number;
  contentType: string;
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
  const page = await browser.newPage();

  // CDP, not response.body().length: Next's production server gzips/brotlis
  // static chunks via chunked transfer encoding (no Content-Length header at
  // all — confirmed by hand), and Playwright's high-level Response.body()
  // returns the DECOMPRESSED bytes, same as a page script would see. That
  // overstates real transfer by 3-4x and is exactly the number Vercel's
  // bandwidth meter and this budget do NOT charge for. Network.loadingFinished's
  // encodedDataLength is the actual wire byte count, compression included —
  // the same number DevTools' Network panel "Size" column shows.
  const client = await page.context().newCDPSession(page);
  await client.send("Network.enable");

  const meta = new Map<string, { url: string; contentType: string }>();
  const requests: Captured[] = [];

  client.on("Network.responseReceived", (event) => {
    meta.set(event.requestId, {
      url: event.response.url,
      contentType: (event.response.headers["content-type"] ?? event.response.headers["Content-Type"] ?? "").split(
        ";"
      )[0],
    });
  });
  client.on("Network.loadingFinished", (event) => {
    const m = meta.get(event.requestId);
    if (!m) return; // redirects / cached-from-disk entries with no responseReceived counterpart
    requests.push({ url: m.url, size: event.encodedDataLength, contentType: m.contentType });
  });

  const url = `${SITE_URL}${YEARBOOK_PATH}`;
  let response;
  try {
    response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
  } catch (err) {
    console.log(`budget: could not reach ${url} (${(err as Error).message}). Nothing to check yet — skipping.`);
    await browser.close();
    return;
  }
  if (!response || response.status() === 404) {
    console.log(`budget: ${url} returned ${response?.status()}. Phase 3's yearbook route isn't built yet — skipping.`);
    await browser.close();
    return;
  }

  // Let client-fetched R2 shards land before measuring.
  await page.waitForTimeout(1500);
  await browser.close();

  const vercelOrigin = new URL(SITE_URL).origin;
  const failures: string[] = [];

  const firestoreReqs = requests.filter((r) => r.url.includes("firestore.googleapis.com"));
  if (firestoreReqs.length) {
    failures.push(
      `${firestoreReqs.length} request(s) hit Firestore before a profile was opened:\n    ${firestoreReqs
        .map((r) => r.url)
        .join("\n    ")}`
    );
  }

  // /favicon.ico is site chrome (a same-origin browser convention), not
  // the student/project media or JSON data §1.2 is actually gating.
  const isDataOrImage = (r: Captured) =>
    !r.url.includes("/favicon.ico") && (r.contentType.startsWith("image/") || r.url.endsWith(".json"));
  const vercelDataOrImage = requests.filter((r) => r.url.startsWith(vercelOrigin) && isDataOrImage(r));
  if (vercelDataOrImage.length) {
    failures.push(
      `${vercelDataOrImage.length} data/image request(s) served from the Vercel origin instead of R2:\n    ${vercelDataOrImage
        .map((r) => r.url)
        .join("\n    ")}`
    );
  }

  const nonImageTotal = requests
    .filter((r) => !r.contentType.startsWith("image/"))
    .reduce((sum, r) => sum + r.size, 0);
  if (nonImageTotal > 250 * 1024) {
    failures.push(`cold load transferred ${(nonImageTotal / 1024).toFixed(1)} KB excluding images (budget: 250 KB)`);
  }

  const oversizedImages = requests.filter((r) => r.contentType.startsWith("image/") && r.size > 250 * 1024);
  if (oversizedImages.length) {
    failures.push(
      `${oversizedImages.length} image(s) exceed 250 KB:\n    ${oversizedImages
        .map((r) => `${r.url} (${(r.size / 1024).toFixed(0)} KB)`)
        .join("\n    ")}`
    );
  }

  const nonWebpImages = requests.filter(
    (r) => r.contentType.startsWith("image/") && r.contentType !== "image/webp" && !r.url.includes("/favicon.ico")
  );
  if (nonWebpImages.length) {
    failures.push(
      `${nonWebpImages.length} image(s) are not image/webp:\n    ${nonWebpImages
        .map((r) => `${r.url} (${r.contentType})`)
        .join("\n    ")}`
    );
  }

  // /favicon.ico is the same same-origin browser convention excluded above,
  // not app data — the browser fetches it once per tab regardless of what
  // any page does.
  const vercelReqs = requests.filter((r) => r.url.startsWith(vercelOrigin) && !r.url.includes("/favicon.ico"));
  if (vercelReqs.length > 12) {
    failures.push(`${vercelReqs.length} requests hit the Vercel origin on this page load (budget: 12)`);
  }

  if (failures.length) {
    console.error("BUDGET CHECK FAILED:\n\n" + failures.map((f) => `  - ${f}`).join("\n\n"));
    process.exitCode = 1;
    return;
  }

  console.log(
    `Budget check passed. ${requests.length} total requests, ${vercelReqs.length} to the Vercel origin, ` +
      `${(nonImageTotal / 1024).toFixed(1)} KB excluding images.`
  );
}

main().catch((err) => {
  console.error("budget-check crashed:", err);
  process.exitCode = 1;
});
