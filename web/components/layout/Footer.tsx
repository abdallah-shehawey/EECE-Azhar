import { COPY } from "@/lib/copy";

export function Footer() {
  return (
    <footer className="border-t border-zinc-900 px-6 py-8 text-center text-xs text-zinc-600">
      <p>{COPY.footer.line1}</p>
      <p className="mt-1">{COPY.footer.line2}</p>
      <p className="mt-1">{COPY.footer.line3}</p>
    </footer>
  );
}
