// Jarvis: the status of every project on this machine. The server collects it
// (server/jarvis.ts); the rules for what's done, what's next and what needs you live here.

import type { AgentState, T3Thread } from "./types";

/** One source's last good answer. `error` is set when the latest read failed; `data` then keeps the one before. */
export interface Source<T> {
  data: T | null;
  at: string | null;
  error: string | null;
}

export interface Landed {
  at: string;
  title: string;
  pr: number | null;
}

export interface GitStatus {
  branch: string;
  /** Uncommitted files. */
  dirty: number;
  /** Commits the branch's remote doesn't have. */
  ahead: number;
  lastCommit: { at: string; title: string } | null;
  /** Commits per day on every branch, oldest first; the last one is today. */
  days: number[];
  /** What landed on the default branch, newest first. */
  landed: Landed[];
  /** The checked-out branch's newest commits that aren't on the default branch. */
  onBranch: Landed[];
  /** Unticked boxes in top-level checklist files. */
  checklists: { file: string; open: number; next: string }[];
}

export type PrState = "ready" | "conflict" | "failing" | "changes" | "draft" | "checking" | "blocked" | "unknown";

export interface JarvisPr {
  number: number;
  title: string;
  url: string;
  mine: boolean;
  state: PrState;
  updatedAt: string;
}

export interface GitHubStatus {
  url: string;
  defaultBranch: string;
  /** null: the repo has no checks. */
  ci: "passing" | "failing" | "running" | null;
  prs: JarvisPr[];
  openPrs: number;
  merged: { number: number; title: string; url: string; branch: string; at: string }[];
  issues: { number: number; title: string; url: string; updatedAt: string }[];
  openIssues: number;
}

export interface HqStatus {
  id: string;
  agents: { id: string; name: string; state: AgentState; on: boolean; needsYou: boolean; doing: string | null }[];
  /** What its agents are waiting on you for. */
  waiting: string[];
  /** Board tasks that aren't done. */
  tasks: { id: string; title: string; status: string }[];
}

/** A to-do you typed for a project. */
export interface Todo {
  id: string;
  text: string;
  at: string;
  doneAt: string | null;
}

export interface JarvisRepo {
  path: string;
  name: string;
  git: Source<GitStatus>;
  /** null: no GitHub remote, or another folder stands for the same repo. */
  github: Source<GitHubStatus> | null;
  /** null: T3 Code isn't installed. */
  t3: Source<T3Thread[]> | null;
  /** null: not in HQ. */
  hq: HqStatus | null;
  todos: Todo[];
}

export interface MacJob {
  label: string;
  name: string;
  /** "Always on", "Every 5 min", "Daily 04:00"… */
  schedule: string;
  state: "running" | "ok" | "failed" | "off";
  alwaysOn: boolean;
  exitCode: number | null;
  log: string | null;
}

export interface JarvisStatus {
  repos: JarvisRepo[];
  /** This machine's own background jobs; null when it isn't a Mac. */
  jobs: Source<MacJob[]> | null;
  /** T3 Code chats that belong to the machine, not to one repo. */
  chats: Source<T3Thread[]> | null;
  reading: boolean;
}

// ---------------------------------------------------------------- rules

const DAY = 24 * 3_600_000;
export const STALE_MS = 10 * 60_000;
const FAILED_CHAT_MS = 3 * DAY;

export type Tone = "now" | "fix" | "ready" | "open" | "quiet";

export interface TodoItem {
  key: string;
  tone: Tone;
  title: string;
  /** Why it's here, e.g. "Waiting for your answer". */
  why: string;
  href: string | null;
  /** A T3 Code chat link (opens the app on a computer). */
  chat?: boolean;
  /** Set on to-dos you typed: they can be ticked. */
  todoId?: string;
  at: string | null;
}

export interface DoneItem {
  key: string;
  title: string;
  at: string;
  href: string | null;
  /** Not merged yet: the branch it's on. */
  branch?: string;
  todoId?: string;
}

export const PR_LABEL: Record<PrState, string> = {
  ready: "Ready to merge",
  conflict: "Merge conflict",
  failing: "Checks failing",
  changes: "Changes requested",
  draft: "Draft",
  checking: "Checks running",
  blocked: "Waiting for review or checks",
  unknown: "Open",
};
const PR_TONE: Record<PrState, Tone> = { ready: "ready", conflict: "fix", failing: "fix", changes: "fix", draft: "open", checking: "open", blocked: "open", unknown: "open" };
export const prTone = (pr: JarvisPr) => PR_TONE[pr.state];

/** Open PRs you opened, ready ones first, then ones to fix. */
export function myPrs(repo: JarvisRepo): JarvisPr[] {
  const order: Tone[] = ["ready", "fix", "open"];
  return (repo.github?.data?.prs ?? []).filter((p) => p.mine).sort((a, b) => order.indexOf(prTone(a)) - order.indexOf(prTone(b)) || b.updatedAt.localeCompare(a.updatedAt));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function chatNeeds(chats: T3Thread[] | null | undefined, now: number): TodoItem[] {
  return (chats ?? []).flatMap((t): TodoItem[] => {
    const item = { key: `chat:${t.id}`, tone: "now" as const, title: t.title, href: t.link, chat: true, at: t.updatedAt };
    if (t.status === "waiting") return [{ ...item, why: "Waiting for your answer" }];
    if (t.status === "failed" && now - Date.parse(t.updatedAt) < FAILED_CHAT_MS) return [{ ...item, why: "Chat failed" }];
    return [];
  });
}

/** Everything left to do in a project, most urgent first. Each thing is listed once. */
export function repoTodo(repo: JarvisRepo, now: number): TodoItem[] {
  const git = repo.git.data;
  const gh = repo.github?.data;
  const items: TodoItem[] = chatNeeds(repo.t3?.data, now);
  const add = (key: string, tone: Tone, title: string, why: string, href: string | null = null, at: string | null = null) => items.push({ key, tone, title, why, href, at });

  repo.hq?.waiting.forEach((w, i) => add(`hq:${i}`, "now", w, "HQ agent needs you"));
  if (gh?.ci === "failing") add("ci", "now", `CI is failing on ${gh.defaultBranch}`, "Checks failed on the latest commit", `${gh.url}/actions?query=branch%3A${encodeURIComponent(gh.defaultBranch)}`);
  for (const t of repo.todos) if (!t.doneAt) items.push({ key: `todo:${t.id}`, tone: "open", title: t.text, why: "Your to-do", href: null, todoId: t.id, at: t.at });
  for (const p of myPrs(repo)) add(`pr:${p.number}`, prTone(p), `#${p.number} ${p.title}`, PR_LABEL[p.state], p.url, p.updatedAt);
  for (const t of repo.hq?.tasks ?? []) add(`task:${t.id}`, "open", `${t.id} ${t.title}`, `Board task, ${t.status}`);
  if (git?.dirty) add("dirty", "open", plural(git.dirty, "uncommitted file"), `On ${git.branch}`, null, git.lastCommit?.at ?? null);
  if (git?.ahead) add("ahead", "open", `${plural(git.ahead, "commit")} not pushed`, `On ${git.branch}`, null, git.lastCommit?.at ?? null);
  for (const i of gh?.issues ?? []) add(`issue:${i.number}`, "quiet", `#${i.number} ${i.title}`, "Open issue", i.url, i.updatedAt);
  if (gh && gh.openIssues > gh.issues.length) add("issues", "quiet", `${gh.openIssues - gh.issues.length} more open issues`, "On GitHub", `${gh.url}/issues`);
  for (const c of git?.checklists ?? []) add(`list:${c.file}`, "quiet", c.next, `${c.file}, ${c.open} unticked`);
  return items;
}

/** What has been done in a project, newest first. */
export function repoDone(repo: JarvisRepo): DoneItem[] {
  const merged = repo.github?.data?.merged ?? [];
  const known = new Set(merged.map((m) => m.number));
  const url = repo.github?.data?.url;
  const branch = repo.git.data?.branch;
  // A squash merge leaves the branch's own commits off the default branch: the merged PR already stands for them.
  const squashedAt = merged.find((m) => m.branch === branch)?.at ?? "";
  return [
    ...merged.map((m) => ({ key: `pr:${m.number}`, title: m.title, at: m.at, href: m.url })),
    ...(repo.git.data?.landed ?? [])
      .filter((c) => c.pr === null || !known.has(c.pr))
      .map((c, i) => ({ key: `c:${i}:${c.at}`, title: c.title, at: c.at, href: c.pr && url ? `${url}/pull/${c.pr}` : null })),
    ...(repo.git.data?.onBranch ?? []).filter((c) => c.at > squashedAt).map((c, i) => ({ key: `b:${i}:${c.at}`, title: c.title, at: c.at, href: null, branch })),
    ...repo.todos.flatMap((t) => (t.doneAt ? [{ key: `todo:${t.id}`, title: t.text, at: t.doneAt, href: null, todoId: t.id }] : [])),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export interface Need extends TodoItem {
  /** The project's name, or "This Mac". */
  where: string;
  path: string | null;
}

/** Everything that needs you now, across every project. */
export function selectNeeds(s: JarvisStatus, now: number): Need[] {
  return [
    ...s.repos.flatMap((r) => repoTodo(r, now).filter((t) => t.tone === "now").map((t) => ({ ...t, where: r.name, path: r.path }))),
    ...chatNeeds(s.chats?.data, now).map((t) => ({ ...t, where: "This Mac", path: null })),
    ...(s.jobs?.data ?? [])
      .filter((j) => j.state === "failed")
      .map((j) => ({ key: `job:${j.label}`, tone: "now" as const, title: j.name, why: jobProblem(j), href: null, at: null, where: "This Mac", path: null })),
  ];
}

export const jobProblem = (j: MacJob) => (j.exitCode ? `Last run failed, exit code ${j.exitCode}` : "Should always be on, but isn't running");

export const isLive = (t: T3Thread) => !["completed", "failed", "interrupted", "cancelled", "idle", "rolled_back", "waiting"].includes(t.status);

export interface Problem {
  source: string;
  text: string;
}

/** Sources that couldn't be read or are out of date: with any of these, Jarvis can't say "All clear". */
export function selectProblems(s: JarvisStatus, now: number): Problem[] {
  const sources: [string, { name: string; src: Source<unknown> | null }[]][] = [
    ["git", s.repos.map((r) => ({ name: r.name, src: r.git }))],
    ["GitHub", s.repos.map((r) => ({ name: r.name, src: r.github }))],
    ["T3 Code", [...s.repos.map((r) => ({ name: r.name, src: r.t3 })), { name: "This Mac", src: s.chats }]],
    ["Mac jobs", [{ name: "This Mac", src: s.jobs }]],
  ];
  return sources.flatMap(([source, list]) => {
    const asked = list.filter((x): x is { name: string; src: Source<unknown> } => x.src !== null);
    const bad = asked.filter(({ src }) => src.error || (src.at !== null && now - Date.parse(src.at) > STALE_MS));
    if (!bad.length) return [];
    const where = bad.length === asked.length ? "" : ` for ${bad.slice(0, 3).map((b) => b.name).join(", ")}${bad.length > 3 ? ` and ${bad.length - 3} more` : ""}`;
    return [{ source, text: `${source} couldn't be read${where}${bad[0].src.error ? `: ${bad[0].src.error}` : ""}` }];
  });
}

/** True until every source has answered once (or failed). */
export function stillReading(s: JarvisStatus): boolean {
  const waiting = (x: Source<unknown> | null) => x !== null && x.at === null && x.error === null;
  return waiting(s.jobs) || waiting(s.chats) || s.repos.some((r) => waiting(r.git) || waiting(r.github) || waiting(r.t3));
}

export interface Headline {
  title: string;
  tone: "clear" | "now" | "fix" | "unsure";
  needs: number;
  toFix: number;
}

/** The dial. "All clear" only when everything was read and nothing is left to fix. */
export function selectHeadline(s: JarvisStatus | null, connected: boolean, now: number): Headline {
  if (!s) return { title: connected ? "Reading…" : "Not connected", tone: "unsure", needs: 0, toFix: 0 };
  const needs = selectNeeds(s, now).length;
  const toFix = s.repos.reduce((n, r) => n + myPrs(r).filter((p) => prTone(p) === "fix").length, 0);
  const base = { needs, toFix };
  if (!connected) return { ...base, title: "Not connected", tone: "unsure" };
  if (needs) return { ...base, title: `${needs} need${needs === 1 ? "s" : ""} you`, tone: "now" };
  if (stillReading(s)) return { ...base, title: "Reading…", tone: "unsure" };
  if (selectProblems(s, now).length) return { ...base, title: "Not sure", tone: "unsure" };
  if (toFix) return { ...base, title: "Nothing urgent", tone: "fix" };
  return { ...base, title: "All clear", tone: "clear" };
}

/** When something last happened in a project (commit, merge or chat), for sorting. */
export function lastActive(r: JarvisRepo): number {
  return Math.max(0, ...[r.git.data?.lastCommit?.at, r.github?.data?.merged[0]?.at, ...(r.t3?.data ?? []).map((t) => t.updatedAt)].map((x) => (x ? Date.parse(x) : 0)));
}

// ---------------------------------------------------------------- the map

export type NodeTone = "failed" | "now" | "running" | "ok" | "idle";

export interface OrbitNode {
  id: string;
  kind: "chat" | "pr" | "agent" | "ci" | "job" | "more";
  tone: NodeTone;
  label: string;
}

export interface OrbitSector {
  /** Repo path, or "mac". */
  id: string;
  name: string;
  nodes: OrbitNode[];
  days: number[];
}

const chatTone = (t: T3Thread, now: number): NodeTone =>
  t.status === "waiting" ? "now" : t.status === "failed" ? (now - Date.parse(t.updatedAt) < FAILED_CHAT_MS ? "failed" : "idle") : isLive(t) ? "running" : t.status === "completed" ? "ok" : "idle";
const chatNode = (t: T3Thread, now: number): OrbitNode => ({ id: `chat:${t.id}`, kind: "chat", tone: chatTone(t, now), label: t.title });

export function repoNodes(r: JarvisRepo, now: number): OrbitNode[] {
  const ci = r.github?.data?.ci;
  const prTones: Record<Tone, NodeTone> = { fix: "failed", ready: "ok", open: "idle", now: "now", quiet: "idle" };
  return [
    ...(ci ? [{ id: "ci", kind: "ci" as const, tone: ({ failing: "failed", passing: "ok", running: "running" } as const)[ci], label: `CI ${ci}` }] : []),
    ...(r.hq?.agents ?? []).map((a): OrbitNode => ({ id: `agent:${a.id}`, kind: "agent", tone: a.needsYou ? "now" : !a.on ? "idle" : a.state === "working" ? "running" : "ok", label: a.name })),
    ...(r.t3?.data ?? []).map((t) => chatNode(t, now)),
    ...myPrs(r).map((p): OrbitNode => ({ id: `pr:${p.number}`, kind: "pr", tone: prTones[prTone(p)], label: `#${p.number} ${p.title}` })),
  ];
}

const MAX_SECTORS = 10;

/** Projects on the map (in name order, so they don't jump around), then this Mac. */
export function orbitSectors(s: JarvisStatus, now: number): OrbitSector[] {
  const repos = s.repos
    .map((r) => ({ r, nodes: repoNodes(r, now), needs: repoTodo(r, now).some((t) => t.tone === "now") }))
    .filter((x) => x.nodes.length > 0 || x.needs)
    .sort((a, b) => Number(b.needs) - Number(a.needs) || lastActive(b.r) - lastActive(a.r))
    .slice(0, MAX_SECTORS)
    .sort((a, b) => a.r.name.localeCompare(b.r.name))
    .map(({ r, nodes }) => ({ id: r.path, name: r.name, nodes, days: r.git.data?.days ?? [] }));
  const mac: OrbitNode[] = [
    ...(s.jobs?.data ?? []).map((j): OrbitNode => ({ id: `job:${j.label}`, kind: "job", tone: ({ failed: "failed", running: "running", ok: "ok", off: "idle" } as const)[j.state], label: j.name })),
    ...(s.chats?.data ?? []).map((t) => chatNode(t, now)),
  ];
  return mac.length ? [...repos, { id: "mac", name: "This Mac", nodes: mac, days: [] }] : repos;
}
