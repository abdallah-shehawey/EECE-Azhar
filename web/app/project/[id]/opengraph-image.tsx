import { ImageResponse } from "next/og";
import { loadProjectPageData } from "@/lib/data/detail.server";
import { COPY } from "@/lib/copy";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await loadProjectPageData(id);
  const name = project?.name ?? "";
  const scope = project
    ? `${project.departmentName} graduation project · Class of ${project.classYear}`
    : COPY.site.tagline;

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
        <div style={{ display: "flex", alignItems: "center", gap: 24, marginTop: 24 }}>
          <div style={{ display: "flex", fontSize: 72 }}>{project?.icon || "🎓"}</div>
          <div style={{ display: "flex", fontSize: 56, fontWeight: 600, color: "#fafafa", maxWidth: 900 }}>{name}</div>
        </div>
        <div style={{ display: "flex", marginTop: 16, fontSize: 30, color: "#a1a1aa" }}>{scope}</div>
      </div>
    ),
    { ...size }
  );
}
