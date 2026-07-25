import { ImageResponse } from "next/og";
import { COPY } from "@/lib/copy";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = COPY.meta.homeTitle;

// Generated, not a static asset — content-plan.md §5 flags the old OG image
// as a liability precisely because it says "Class of 2026" forever. A
// generated image can never go stale the same way.
export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          width: "100%",
          height: "100%",
          background: "linear-gradient(135deg, #0a0a0c 0%, #0f172a 100%)",
          padding: "80px",
        }}
      >
        <div style={{ display: "flex", fontSize: 28, color: "#22d3ee", letterSpacing: 2, textTransform: "uppercase" }}>
          {COPY.site.name}
        </div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 60, fontWeight: 600, color: "#fafafa" }}>
          Al-Azhar Engineering, class by class
        </div>
        <div style={{ display: "flex", marginTop: 20, fontSize: 28, color: "#a1a1aa", maxWidth: 900 }}>
          {COPY.site.tagline}
        </div>
      </div>
    ),
    { ...size }
  );
}
