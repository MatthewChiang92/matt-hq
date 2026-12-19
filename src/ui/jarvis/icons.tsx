// Jarvis's line icons, on a 24 × 24 grid.

import type { OrbitNode } from "../../data/jarvis";

export const PATHS = {
  chat: "M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z",
  pr: "M6 9v12M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 15V9a3 3 0 0 0-3-3h-3",
  agent: "M5 9h14v10H5zM12 9V5M9.5 14h.01M14.5 14h.01M2 13v3M22 13v3",
  ci: "M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM9 12l2 2 4-4",
  job: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  more: "",
  mac: "M3 5h18v11H3zM9 20h6M12 16v4",
  refresh: "M20 11a8 8 0 0 0-14.5-4L3 9.5M3 4v5.5h5.5M4 13a8 8 0 0 0 14.5 4l2.5-2.5M21 20v-5.5h-5.5",
  warn: "M12 9v4M12 17h.01M12 3 2 20h20z",
  check: "M5 12l5 5 9-10",
} as const;

export function Icon({ name, className }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" width={16} height={16} aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The icon for something in a project's lists, from its key ("chat:…", "pr:12", "ci"…). */
export function iconFor(key: string): Exclude<OrbitNode["kind"], "more"> | "warn" {
  const kind = key.split(":")[0];
  return kind === "chat" || kind === "pr" || kind === "ci" || kind === "job" ? kind : kind === "hq" ? "agent" : "warn";
}
