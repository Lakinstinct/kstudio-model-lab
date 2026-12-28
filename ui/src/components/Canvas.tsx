import { useRef, useState } from "react";
import type { MaskRect } from "../types";

interface Props {
  title: string;
  url: string | null;
  note?: string;
  zoom: "fit" | "100";
  allowMask?: boolean;
  mask: MaskRect | null;
  onMask?: (m: MaskRect | null) => void;
  transparent?: boolean;
}

export default function Canvas({
  title,
  url,
  note,
  zoom,
  allowMask,
  mask,
  onMask,
  transparent,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);

  function rel(e: React.MouseEvent<HTMLDivElement>): { x: number; y: number } | null {
    const el = e.currentTarget.querySelector("img") as HTMLImageElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    if (x < 0 || y < 0 || x > 1 || y > 1) return null;
    return { x, y };
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-line last:border-r-0">
      <div className="flex items-center justify-between border-b border-line-soft px-3 py-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          {title}
        </span>
        <span className="font-mono text-[11px] text-muted">{note ?? ""}</span>
      </div>
      <div
        ref={box}
        className={`relative min-h-0 flex-1 overflow-auto ${transparent ? "checker" : "bg-paper-2"}`}
        onMouseDown={(e) => {
          if (!allowMask) return;
          const p = rel(e);
          if (!p) return;
          setStart(p);
          setDrag({ x: p.x, y: p.y, w: 0, h: 0 });
        }}
        onMouseMove={(e) => {
          if (!start) return;
          const p = rel(e);
          if (!p) return;
          setDrag({
            x: Math.min(start.x, p.x),
            y: Math.min(start.y, p.y),
            w: Math.abs(p.x - start.x),
            h: Math.abs(p.y - start.y),
          });
        }}
        onMouseUp={() => {
          if (drag && drag.w > 0.01 && drag.h > 0.01) onMask?.(drag);
          setStart(null);
          setDrag(null);
        }}
      >
        {url ? (
          <img
            src={url}
            alt={title}
            draggable={false}
            className={
              zoom === "100" ? "pixel block" : "block max-h-full max-w-full object-contain"
            }
            style={zoom === "100" ? { maxWidth: "none", maxHeight: "none" } : undefined}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted">
            nothing loaded
          </div>
        )}
        {(drag ?? mask) && (
          <div
            className="pointer-events-none absolute border-2 border-accent bg-accent/15"
            style={{
              left: `${(drag ?? mask)!.x * 100}%`,
              top: `${(drag ?? mask)!.y * 100}%`,
              width: `${(drag ?? mask)!.w * 100}%`,
              height: `${(drag ?? mask)!.h * 100}%`,
            }}
          />
        )}
      </div>
    </div>
  );
}
