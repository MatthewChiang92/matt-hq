// Demo data for Jarvis (`pnpm dev`): a few made-up projects.

import type { JarvisPr, JarvisRepo, JarvisStatus, PrState, Source } from "../jarvis";
import type { T3Thread } from "../types";

const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
const ok = <T>(data: T): Source<T> => ({ data, at: at(0), error: null });
const chat = (title: string, status: string, hoursAgo: number): T3Thread => ({ id: title, title, status, model: "claude-opus-5-5", link: "https://app.t3.codes/threads/demo/demo", updatedAt: at(hoursAgo), pullRequests: [] });
const pr = (number: number, title: string, state: PrState, hoursAgo: number): JarvisPr => ({ number, title, state, url: `https://github.com/demo/demo/pull/${number}`, mine: true, updatedAt: at(hoursAgo) });

function repo(name: string, hours: number, days: number[], landed: string[], over: { ci?: "passing" | "failing"; prs?: JarvisPr[]; chats?: T3Thread[]; dirty?: number; hq?: JarvisRepo["hq"]; todo?: string[] } = {}): JarvisRepo {
  return {
    path: `/demo/${name}`,
    name,
    git: ok({
      branch: "main",
      dirty: over.dirty ?? 0,
      ahead: 0,
      lastCommit: { at: at(hours), title: landed[0] },
      days: [...Array<number>(14 - days.length).fill(0), ...days],
      landed: landed.map((title, i) => ({ at: at(hours + i * 20), title, pr: null })),
      onBranch: [],
      checklists: [],
    }),
    github: ok({ url: `https://github.com/demo/${name}`, defaultBranch: "main", ci: over.ci ?? null, prs: over.prs ?? [], openPrs: over.prs?.length ?? 0, merged: [], issues: [], openIssues: 0 }),
    t3: ok(over.chats ?? []),
    hq: over.hq ?? null,
    todos: (over.todo ?? []).map((text, i) => ({ id: `${name}-${i}`, text, at: at(30), doneAt: null })),
  };
}

export function mockJarvis(): JarvisStatus {
  return {
    repos: [
      repo("Askwell", 1, [4, 7, 2, 0, 5, 9, 12, 6], ["Stream answers as they're written", "Upload PDFs up to 20 MB", "Sign in with Google"], {
        ci: "passing",
        prs: [pr(41, "Chat route", "ready", 2), pr(39, "Billing page", "conflict", 30), pr(42, "Rate limits", "checking", 1)],
        chats: [chat("Speed up search", "running", 0.1)],
        hq: { id: "askwell", agents: [{ id: "a", name: "Michael", state: "working", on: true, needsYou: false, doing: "P3-T02 Chat route" }, { id: "b", name: "Dwight", state: "needs-input", on: true, needsYou: true, doing: null }], waiting: ["Dwight: max PDF size 10 MB or 20 MB?"], tasks: [{ id: "P3-T04", title: "Share a chat by link", status: "todo" }] },
      }),
      repo("trailmap", 6, [0, 3, 1, 0, 2, 8], ["Offline maps", "Elevation profile"], { ci: "failing", chats: [chat("Fix the flaky map test", "waiting", 0.5)], dirty: 3 }),
      repo("recipe-box", 50, [2, 5, 0, 0, 0], ["Scale a recipe to any number of people"], { ci: "passing", prs: [pr(12, "Shopping list", "ready", 60)], todo: ["Ask Sam to test the iPad layout"] }),
      repo("portfolio", 900, [], ["New case study page"]),
    ],
    jobs: ok([
      { label: "com.demo.backup", name: "backup", schedule: "Daily 02:00", state: "ok", alwaysOn: false, exitCode: 0, log: null },
      { label: "com.demo.matthq", name: "matthq", schedule: "Always on", state: "running", alwaysOn: true, exitCode: null, log: null },
      { label: "com.demo.prices", name: "price refresh", schedule: "Daily 04:00", state: "failed", alwaysOn: false, exitCode: 1, log: "~/Library/Logs/prices.log" },
    ]),
    chats: ok([]),
    reading: false,
  };
}
