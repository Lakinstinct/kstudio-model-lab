import { useEffect, useRef, useState } from "react";
import type { LogLine } from "../types";

const LEVEL: Record<string, string> = {
  info: "text-ink-soft",
  warn: "text-[#8a5a12]",
  error: "text-danger",
};

export default function LogPanel({ lines }: { lines: LogLine[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, follow]);

  const shown = filter
    ? lines.filter((l) => JSON.stringify(l).toLowerCase().includes(filter.toLowerCase()))
    : lines;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Log</span>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="filter"
          className="min-w-0 flex-1 rounded border border-line bg-white px-2 py-1 font-mono text-[11px] outline-none focus:border-accent"
        />
        <label className="flex items-center gap-1 text-[11px] text-muted">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
          follow
        </label>
      </div>
      <div
        ref={box}
        className="min-h-0 flex-1 overflow-auto px-2 py-1 font-mono text-[11px] leading-[1.45]"
      >
        {shown.length === 0 && <div className="px-1 py-2 text-muted">no events yet</div>}
        {shown.map((l, i) => (
          <div key={i} className="whitespace-pre-wrap break-words">
            <span className="text-muted">{l.ts.slice(11, 23)}</span>{" "}
            <span className={LEVEL[l.lvl] ?? "text-ink-soft"}>{l.lvl.padEnd(5)}</span>{" "}
            <span className="text-accent">{l.code}</span> <span className="text-ink">{l.evt}</span>{" "}
            <span className="text-ink-soft">{rest(l)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function rest(l: LogLine): string {
  const skip = new Set(["ts", "lvl", "evt", "code"]);
  return Object.entries(l)
    .filter(([k]) => !skip.has(k))
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(" ");
}
