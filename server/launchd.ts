// This Mac's own background jobs: ~/Library/LaunchAgents and what `launchctl list` says about them.
// Plists can hold keys in their arguments and environment, so only the fields below are used.

import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { MacJob } from "../src/data/jarvis";
import { run } from "./lib/exec";

const DIR = join(homedir(), "Library", "LaunchAgents");
const VENDOR = /^com\.(google|apple|microsoft|adobe)\./i;

interface Calendar {
  Minute?: number;
  Hour?: number;
  Day?: number;
  Weekday?: number;
  Month?: number;
}

export interface Plist {
  Label?: string;
  KeepAlive?: boolean | Record<string, unknown>;
  StartInterval?: number;
  StartCalendarInterval?: Calendar | Calendar[];
  StandardErrorPath?: string;
  StandardOutPath?: string;
}

type Loaded = Map<string, { running: boolean; exit: number }>;

export const hasLaunchd = () => process.platform === "darwin" && existsSync(DIR);

/** `launchctl list`: "PID<tab>Status<tab>Label", with "-" for a job that isn't running. */
export function parseLaunchctl(text: string): Loaded {
  return new Map(
    text
      .split("\n")
      .map((l) => l.split("\t"))
      .filter((c) => c.length === 3 && c[0] !== "PID")
      .map(([pid, status, label]) => [label, { running: pid !== "-", exit: Number(status) }]),
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const pad = (n: number) => String(n).padStart(2, "0");

function calendar(c: Calendar): string {
  if (c.Hour === undefined) return c.Minute === undefined ? "On a schedule" : `Hourly at :${pad(c.Minute)}`;
  const time = `${pad(c.Hour)}:${pad(c.Minute ?? 0)}`;
  if (c.Weekday !== undefined) return `${DAYS[c.Weekday]} ${time}`;
  if (c.Day !== undefined) return `Day ${c.Day} of the month, ${time}`;
  return `Daily ${time}`;
}

function schedule(p: Plist): string {
  if (p.KeepAlive) return "Always on";
  if (p.StartCalendarInterval) return [p.StartCalendarInterval].flat().map(calendar).join(", ");
  if (p.StartInterval) return p.StartInterval < 120 ? `Every ${p.StartInterval} s` : `Every ${Math.round(p.StartInterval / 60)} min`;
  return "At login";
}

/** "com.acme.file-watch" → "file-watch", "sg.shop.refresh" → "shop refresh". */
function nameOf(label: string, user: string) {
  const parts = label.split(".").slice(1);
  return (parts[0] === user && parts.length > 1 ? parts.slice(1) : parts).join(" ") || label;
}

export function toJob(p: Plist & { Label: string }, loaded: Loaded, user: string): MacJob {
  const now = loaded.get(p.Label);
  // KeepAlive can also be conditions (e.g. only restart after a crash); then stopping cleanly is fine.
  const broken = now && !now.running && (now.exit !== 0 || p.KeepAlive === true);
  return {
    label: p.Label,
    name: nameOf(p.Label, user),
    schedule: schedule(p),
    state: !now ? "off" : now.running ? "running" : broken ? "failed" : "ok",
    alwaysOn: !!p.KeepAlive,
    exitCode: now && !now.running ? now.exit : null,
    log: p.StandardErrorPath ?? p.StandardOutPath ?? null,
  };
}

export async function readJobs(): Promise<MacJob[]> {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".plist") && !VENDOR.test(f));
  const [list, ...plists] = await Promise.all([run("launchctl", ["list"]), ...files.map((f) => run("plutil", ["-convert", "json", "-o", "-", join(DIR, f)]))]);
  if (!list.ok) throw new Error("launchctl list failed");
  const loaded = parseLaunchctl(list.stdout);
  const user = homedir().split("/").pop() ?? "";
  return plists
    .map((r, i): Plist => (r.ok ? (JSON.parse(r.stdout) as Plist) : { Label: files[i].replace(/\.plist$/, "") })) // plutil can't turn dates or data into JSON
    .filter((p): p is Plist & { Label: string } => !!p.Label)
    .map((p) => toJob(p, loaded, user))
    .sort((a, b) => a.name.localeCompare(b.name));
}
