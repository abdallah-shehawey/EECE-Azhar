import { ImageResponse } from "next/og";
import { genderFromSlug, genderLabel } from "@/lib/site";
import { COPY } from "@/lib/copy";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ gender: string }> }) {
  const { gender: slug } = await params;
  const gender = genderFromSlug(slug);
  const campus = gender ? genderLabel(gender) : "";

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
        <div style={{ display: "flex", fontSize: 24, color: "#22d3ee", letterSpacing: 2, textTransform: "uppercase" }}>
          {COPY.site.name}
        </div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 60, fontWeight: 600, color: "#fafafa" }}>
          Yearbook · {campus}
        </div>
        <div style={{ display: "flex", marginTop: 16, fontSize: 30, color: "#a1a1aa" }}>
          Faculty of Engineering · Al-Azhar University
        </div>
      </div>
    ),
    { ...size }
  );
}
