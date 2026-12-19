// Jarvis: reads the status of every project on this machine, in HQ or not, while a browser
// is looking. Read-only: it never fetches, so your repos don't change.
// What the data means (done, to do, needs you) is in src/data/jarvis.ts.

import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { selectAttention } from "../src/data/attention";
import type { GitHubStatus, GitStatus, HqStatus, JarvisStatus, MacJob, Source } from "../src/data/jarvis";
import type { OfficeEvent } from "../src/data/source";
import type { AgentStatus, T3Thread } from "../src/data/types";
import { fetchOverview } from "./github";
import { hasLaunchd, readJobs } from "./launchd";
import { has, run } from "./lib/exec";
import { log } from "./lib/log";
import type { ProjectRuntime } from "./project";
import { projectsDir, type Projects } from "./projects";
import { detectRepo } from "./repo";
import { currentThreads, listThreads } from "./t3";
import { Todos } from "./todos";

type JarvisEvent = Extract<OfficeEvent, { type: "jarvis" }>;

const DAYS = 14;
const CHECKLIST = /(todo|checklist|progress|roadmap|readme)/i;
const PR_REF = /\s*\(#(\d+)\)$/;
const MERGE = /^Merge pull request #(\d+)/;

const none = <T>(): Source<T> => ({ data: null, at: null, error: null });
/** A failed read keeps the last good data and says why. */
const settle = <T>(old: Source<T> | undefined, r: T | Error): Source<T> =>
  r instanceof Error ? { ...(old ?? none<T>()), error: r.message.slice(0, 200) } : { data: r, at: new Date().toISOString(), error: null };
const attempt = <T>(p: Promise<T>): Promise<T | Error> => p.catch((e) => (e instanceof Error ? e : new Error(String(e))));

/** Runs `fn` over `items`, at most `n` at a time. */
async function each<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await fn(item);
  };
  await Promise.all(Array.from({ length: n }, worker));
}

// ---------------------------------------------------------------- git

async function git(root: string, args: string[]): Promise<string> {
  const r = await run("git", ["--no-optional-locks", ...args], { cwd: root });
  if (!r.ok) throw new Error(r.stderr.trim().split("\n")[0] || `git ${args[0]} failed`);
  return r.stdout;
}

/** Commits per day for the last two weeks, oldest first, in this machine's time zone. */
export function perDay(times: number[], now: Date): number[] {
  const days = Array.from({ length: DAYS }, () => 0);
  const today = new Date(now).setHours(0, 0, 0, 0);
  for (const t of times) {
    // Rounded, because a day is 23 or 25 hours when the clocks change.
    const back = Math.round((today - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
    if (back >= 0 && back < DAYS) days[DAYS - 1 - back] += 1;
  }
  return days;
}

/** `git log --first-parent` records → what landed: a merge shows its PR's title, not "Merge pull request". */
export function parseLanded(out: string): GitStatus["landed"] {
  return out
    .split("\x1e")
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [time, subject, body = ""] = r.split("\x1f");
      const at = new Date(Number(time) * 1000).toISOString();
      const merge = subject.match(MERGE);
      if (merge) return { at, title: body.trim().split("\n")[0] || subject, pr: Number(merge[1]) };
      const squash = subject.match(PR_REF);
      return { at, title: subject.replace(PR_REF, ""), pr: squash ? Number(squash[1]) : null };
    });
}

export function parseStatus(out: string): Pick<GitStatus, "branch" | "dirty" | "ahead"> {
  const lines = out.split("\n").filter(Boolean);
  const head = (key: string) => lines.find((l) => l.startsWith(`# branch.${key} `))?.slice(key.length + 10);
  return {
    branch: head("head") ?? "",
    dirty: lines.filter((l) => !l.startsWith("#")).length,
    ahead: Number(head("ab")?.match(/^\+(\d+)/)?.[1] ?? 0),
  };
}

/** `git grep -n` lines ("file:12:- [ ] text") → one entry per checklist file. */
export function parseChecklists(out: string): GitStatus["checklists"] {
  const files = new Map<string, { file: string; open: number; next: string }>();
  for (const line of out.split("\n")) {
    const m = line.match(/^([^:]+):\d+:\s*[-*] \[ \] (.+)$/);
    if (!m || !CHECKLIST.test(m[1])) continue;
    const f = files.get(m[1]);
    if (f) f.open += 1;
    else files.set(m[1], { file: m[1], open: 1, next: m[2].replace(/[*`]/g, "").trim().slice(0, 160) });
  }
  return [...files.values()];
}

async function readGit(root: string): Promise<GitStatus> {
  const exists = async (ref: string) => (await run("git", ["rev-parse", "--verify", "-q", ref], { cwd: root })).ok;
  const [hasCommits, hasOrigin] = await Promise.all([exists("HEAD"), exists("origin/HEAD")]);
  const FORMAT = "--format=%ct%x1f%s%x1f%b%x1e";
  const log = (...args: string[]) => (hasCommits ? git(root, ["log", ...args]) : Promise.resolve(""));
  const [status, times, landed, onBranch, last, boxes] = await Promise.all([
    git(root, ["status", "--porcelain=v2", "--branch"]),
    // Not --all: that counts T3 Code's hidden checkpoint refs too.
    log("--branches", "--remotes", "--no-merges", `--since=${DAYS + 1}.days`, "--format=%ct"),
    log("--first-parent", "-12", FORMAT, hasOrigin ? "origin/HEAD" : "HEAD"),
    hasOrigin ? log("--first-parent", "--no-merges", "-5", FORMAT, "origin/HEAD..HEAD") : "",
    log("--branches", "--remotes", "-1", "--format=%ct%x1f%s"),
    run("git", ["grep", "-nE", "^\\s*[-*] \\[ \\] ", "--", ":(glob)*.md"], { cwd: root }), // exits 1 when nothing matches
  ]);
  const [at, title] = last.trim().split("\x1f");
  const seconds = times.split("\n").filter(Boolean).map(Number);
  return {
    ...parseStatus(status),
    lastCommit: at ? { at: new Date(Number(at) * 1000).toISOString(), title } : null,
    days: perDay(seconds.map((s) => s * 1000), new Date()),
    landed: parseLanded(landed),
    onBranch: parseLanded(onBranch),
    checklists: parseChecklists(boxes.stdout),
  };
}

// ---------------------------------------------------------------- collector

/** Which folder stands for each GitHub repo: the one named like it, else the first by name. */
export function githubOwners(repos: { path: string; github: string | null }[]): Map<string, string> {
  const owners = new Map<string, string>();
  for (const r of [...repos].sort((a, b) => a.path.localeCompare(b.path))) {
    if (!r.github) continue;
    if (!owners.has(r.github) || basename(r.path) === r.github.split("/")[1]) owners.set(r.github, r.path);
  }
  return owners;
}

/** Repeats a read while anyone is watching. Never overlaps itself. */
export class Loop {
  busy = false;
  private again = false;
  private last = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private everyMs: number,
    private read: () => Promise<void>,
    private active: () => boolean,
    private changed: () => void,
  ) {}

  /** Reads when it's due, or right away with `now`. Mid-read, `now` means once more after this one. */
  kick(now = false) {
    if (this.busy) {
      this.again ||= now;
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.go(), now ? 0 : Math.max(0, this.last + this.everyMs - Date.now()));
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
    this.again = false;
  }

  private async go() {
    this.busy = true;
    this.changed();
    await this.read().catch((e) => log.warn("jarvis:", e instanceof Error ? e.message : e));
    this.busy = false;
    this.last = Date.now();
    this.changed();
    const again = this.again;
    this.again = false;
    if (this.active()) this.kick(again);
  }
}

export class Jarvis {
  private watchers = new Set<(e: JarvisEvent) => void>();
  private repos: { path: string; github: string | null }[] = [];
  private gitBy = new Map<string, Source<GitStatus>>();
  private githubBy = new Map<string, Source<GitHubStatus>>();
  private t3By = new Map<string, Source<T3Thread[]>>();
  private macChats: Source<T3Thread[]> = none();
  private jobs: Source<MacJob[]> | null = hasLaunchd() ? none() : null;
  private hasT3 = true;
  private todos = new Todos();
  private loops: Loop[];
  private timer: NodeJS.Timeout | null = null;
  private last = "";

  constructor(private projects: Projects) {
    const loop = (seconds: number, read: () => Promise<void>) =>
      new Loop(seconds * 1000, read, () => this.watchers.size > 0, () => this.changed());
    this.loops = [loop(60, () => this.readRepos()), loop(120, () => this.readGitHub()), loop(90, () => this.readT3())];
    if (this.jobs) this.loops.push(loop(60, () => this.readMacJobs()));
    projects.onHubEvent = () => this.changed();
  }

  /** Sends the status now and on every change, until `unwatch`. */
  async watch(fn: (e: JarvisEvent) => void) {
    this.watchers.add(fn);
    if (!this.repos.length) await this.discover();
    if (!this.watchers.has(fn)) return; // it left meanwhile
    fn(this.event());
    for (const l of this.loops) l.kick();
  }

  unwatch(fn: (e: JarvisEvent) => void) {
    this.watchers.delete(fn);
    if (!this.watchers.size) for (const l of this.loops) l.stop();
  }

  refresh() {
    if (this.watchers.size) for (const l of this.loops) l.kick(true);
  }

  addTodo(path: string, text: string) {
    if (!this.repos.some((r) => r.path === path)) return;
    this.todos.add(path, text);
    this.changed();
  }

  setTodo(path: string, id: string, state: string) {
    if (state !== "open" && state !== "done" && state !== "removed") return;
    this.todos.set(path, id, state);
    this.changed();
  }

  private event(): JarvisEvent {
    const inHq = new Map([...this.projects.runtimes.values()].map((rt) => [rt.hub.repo.root, rt]));
    const owners = githubOwners(this.repos);
    const repos = this.repos.map((r) => {
      const rt = inHq.get(r.path);
      return {
        path: r.path,
        name: rt?.hub.snap.config.project.name ?? basename(r.path),
        git: this.gitBy.get(r.path) ?? none<GitStatus>(),
        github: r.github && owners.get(r.github) === r.path ? (this.githubBy.get(r.github) ?? none<GitHubStatus>()) : null,
        t3: this.hasT3 ? (this.t3By.get(r.path) ?? none<T3Thread[]>()) : null,
        hq: rt ? this.hqStatus(rt) : null,
        todos: this.todos.of(r.path),
      };
    });
    const status: JarvisStatus = {
      repos: repos.sort((a, b) => a.name.localeCompare(b.name)),
      jobs: this.jobs,
      chats: this.hasT3 ? this.macChats : null,
      reading: this.loops.some((l) => l.busy),
    };
    return { type: "jarvis", status };
  }

  private hqStatus(rt: ProjectRuntime): HqStatus {
    const snap = rt.hub.snap;
    const name = (id: string) => rt.hub.name(id);
    // Its ready PRs and T3 chats are left out: those come from GitHub and T3 Code directly.
    const a = selectAttention(snap);
    const failed = snap.agents.filter((x) => x.session.state === "failed");
    const needsYou = new Set([...a.asking, ...a.access, ...a.blocked, ...failed].map((x) => x.agentId).concat(a.items.map((i) => i.fromId)));
    const doing = (x: AgentStatus) => {
      const task = snap.tasks.find((t) => t.id === x.currentTaskId);
      return task ? `${task.id} ${task.title}` : null;
    };
    return {
      id: rt.id,
      agents: snap.agents.map((x) => ({ id: x.agentId, name: name(x.agentId), state: x.state, on: x.session.state === "running", needsYou: needsYou.has(x.agentId), doing: doing(x) })),
      waiting: [
        ...a.asking.map((x) => `${name(x.agentId)}: ${x.note ?? "has a question"}`),
        ...a.items.map((i) => `${name(i.fromId)}: ${i.title}`),
        ...a.access.map((r) => `${name(r.agentId)} wants access to ${r.domain}`),
        ...a.blocked.map((b) => `${name(b.agentId)} has ${b.count} blocked request${b.count === 1 ? "" : "s"}`),
        ...failed.map((x) => `${name(x.agentId)} couldn't start${x.session.detail ? `: ${x.session.detail}` : ""}`),
      ],
      tasks: snap.tasks.filter((t) => t.status !== "done").map((t) => ({ id: t.id, title: t.title, status: t.status })),
    };
  }

  /** Tells watchers, a few times a second at most and only when something changed. */
  private changed() {
    if (this.timer || !this.watchers.size) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const e = this.event();
      const json = JSON.stringify(e);
      if (json === this.last) return;
      this.last = json;
      for (const fn of this.watchers) fn(e);
    }, 300);
  }

  // ------------------------------------------------------------ reads

  /** Repos directly inside the projects folder, plus HQ's own. A linked worktree's .git is a file, so it isn't one. */
  private async discover() {
    const dir = projectsDir();
    const root = existsSync(dir) ? realpathSync.native(dir) : null;
    const isRepo = (path: string) => existsSync(join(path, ".git")) && statSync(join(path, ".git")).isDirectory();
    const found = root
      ? readdirSync(root, { withFileTypes: true })
          .filter((d) => d.isDirectory() && isRepo(join(root, d.name)))
          .map((d) => join(root, d.name))
      : [];
    const paths = new Set([...found, ...[...this.projects.runtimes.values()].map((rt) => rt.hub.repo.root)]);
    this.repos = await Promise.all(
      [...paths].map(async (path) => {
        const info = await attempt(detectRepo(path));
        return { path, github: info instanceof Error ? null : info.github }; // a broken repo stays listed; reading it says why
      }),
    );
  }

  private async readRepos() {
    await this.discover();
    await each(this.repos, 4, async ({ path }) => {
      this.gitBy.set(path, settle(this.gitBy.get(path), await attempt(readGit(path))));
      this.changed();
    });
  }

  private async readGitHub() {
    const names = [...githubOwners(this.repos).keys()];
    const all = await attempt(fetchOverview(names));
    for (const n of names) this.githubBy.set(n, settle(this.githubBy.get(n), all instanceof Error ? all : (all.get(n) ?? new Error("No answer"))));
  }

  private async readT3() {
    this.hasT3 = await has("t3");
    if (!this.hasT3) return;
    // For a folder T3 Code doesn't know, it answers with the project around it. Chats of the project
    // around the whole projects folder belong to this Mac, not to every repo inside.
    const around = await attempt(listThreads(projectsDir()));
    this.macChats = settle(this.macChats, around instanceof Error ? around : currentThreads(around));
    if (around instanceof Error) {
      // T3 Code isn't answering: no need to ask again for every repo.
      for (const { path } of this.repos) this.t3By.set(path, settle(this.t3By.get(path), around));
      return;
    }
    const aroundIds = new Set(around.map((t) => t.threadId));
    await each(this.repos, 3, async ({ path }) => {
      const raw = await attempt(listThreads(path));
      this.t3By.set(path, settle(this.t3By.get(path), raw instanceof Error ? raw : currentThreads(raw.filter((t) => !aroundIds.has(t.threadId)))));
      this.changed();
    });
  }

  private async readMacJobs() {
    this.jobs = settle(this.jobs ?? undefined, await attempt(readJobs()));
  }
}
