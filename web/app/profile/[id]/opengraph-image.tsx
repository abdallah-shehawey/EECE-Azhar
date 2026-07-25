import { ImageResponse } from "next/og";
import { loadProfilePageData } from "@/lib/data/detail.server";
import { r2PhotoUrl, initials } from "@/lib/photo-url";
import { COPY } from "@/lib/copy";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await loadProfilePageData(id);
  const name = data?.profile.name ?? "";
  const scope = data
    ? `${data.profile.departmentName} · Class of ${data.profile.classYear}`
    : COPY.site.tagline;
  const photo = data ? r2PhotoUrl(data.profile.photo) : null;

  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 48,
          width: "100%",
          height: "100%",
          background: "linear-gradient(135deg, #0a0a0c 0%, #0f172a 100%)",
          padding: "80px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 220,
            height: 220,
            borderRadius: "50%",
            overflow: "hidden",
            background: data?.profile.color ?? "linear-gradient(135deg, #06b6d4, #0891b2)",
            fontSize: 72,
            color: "#fff",
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {photo ? (
            <img src={photo} alt="" width={220} height={220} style={{ objectFit: "cover" }} />
          ) : (
            initials(name || "?")
          )}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 24, color: "#22d3ee", letterSpacing: 2, textTransform: "uppercase" }}>
            {COPY.site.name}
          </div>
          <div style={{ display: "flex", marginTop: 16, fontSize: 56, fontWeight: 600, color: "#fafafa" }}>
            {name}
          </div>
          <div style={{ display: "flex", marginTop: 12, fontSize: 30, color: "#a1a1aa" }}>{scope}</div>
        </div>
      </div>
    ),
    { ...size }
  );
}
