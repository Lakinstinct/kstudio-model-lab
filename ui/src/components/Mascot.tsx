import { useEffect, useRef } from "react";

export type MascotState = "idle" | "thinking" | "working" | "done" | "error";

/**
 * Blob Atelier mascot (MIT, victoriawu-77/blob-atelier), blob series only.
 * The blob series is inline SVG, so nothing is fetched from a CDN and the app
 * stays offline. Animals are deliberately not used: they import three.js.
 */
export default function Mascot({ state, title }: { state: MascotState; title?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!host.current || el.current) return;
    const m = document.createElement("agent-mascot") as HTMLElement & {
      setState?: (s: string) => void;
    };
    m.setAttribute("shape", "mochi");
    m.setAttribute("material", "jelly");
    m.setAttribute("color", "matcha");
    m.setAttribute("eyes", "dot");
    m.setAttribute("state", state);
    m.style.width = "28px";
    m.style.height = "28px";
    m.style.display = "block";
    host.current.appendChild(m);
    el.current = m;
  }, [state]);

  useEffect(() => {
    const m = el.current as (HTMLElement & { setState?: (s: string) => void }) | null;
    if (!m) return;
    m.setAttribute("state", state);
    m.setState?.(state);
  }, [state]);

  return <div ref={host} className="h-7 w-7 shrink-0" title={title ?? state} aria-hidden />;
}
