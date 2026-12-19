// Jarvis's rules (done, to do, needs you, the dial), its map layout, and how it reads
// git, GitHub, launchd and T3 Code answers. No network, no CLIs.
//
//   npx tsx scripts/jarvis-test.ts

import assert from "node:assert/strict";
import { githubOwners, Loop, parseChecklists, parseLanded, parseStatus, perDay } from "../server/jarvis";
import { parseOverview, prState, type OverviewPr } from "../server/github";
import { parseLaunchctl, toJob } from "../server/launchd";
import { currentThreads, type RawThread } from "../server/t3";
import { orbitSectors, repoDone, repoTodo, selectHeadline, selectNeeds, selectProblems, type JarvisPr, type JarvisRepo, type JarvisStatus, type MacJob, type OrbitSector, type PrState, type Source } from "../src/data/jarvis";
import type { T3Thread } from "../src/data/types";
import { C, HUB_R, NODE_R, orbitLayout, R } from "../src/ui/jarvis/orbitLayout";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const iso = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString();
const ok = <T>(data: T): Source<T> => ({ data, at: iso(0), error: null });

const chat = (status: string, hoursAgo = 1): T3Thread => ({ id: status, title: `${status} chat`, status, model: "m", link: "https://app.t3.codes/threads/a/b", updatedAt: iso(hoursAgo), pullRequests: [] });
const pr = (number: number, state: PrState, mine = true): JarvisPr => ({ number, title: `PR ${number}`, url: `https://x/${number}`, mine, state, updatedAt: iso(number) });

function repo(over: { name?: string; ci?: "passing" | "failing" | null; prs?: JarvisPr[]; chats?: T3Thread[] } & Partial<JarvisRepo> = {}): JarvisRepo {
  const name = over.name ?? "app";
  return {
    path: `/code/${name}`,
    name,
    git: ok({ branch: "main", dirty: 0, ahead: 0, lastCommit: { at: iso(2), title: "x" }, days: Array(14).fill(0), landed: [], onBranch: [], checklists: [] }),
    github: ok({ url: "https://x", defaultBranch: "main", ci: over.ci ?? null, prs: over.prs ?? [], openPrs: 0, merged: [], issues: [], openIssues: 0 }),
    t3: ok(over.chats ?? []),
    hq: null,
    todos: [],
    ...Object.fromEntries(Object.entries(over).filter(([k]) => ["git", "github", "t3", "hq", "todos"].includes(k))),
  };
}
const status = (repos: JarvisRepo[], jobs: MacJob[] = []): JarvisStatus => ({ repos, jobs: ok(jobs), chats: ok([]), reading: false });
const title = (s: JarvisStatus, connected = true, now = NOW) => selectHeadline(s, connected, now).title;

const tests: Record<string, () => void | Promise<void>> = {
  "all clear only when everything was read, is fresh and is fine"() {
    assert.equal(title(status([repo({ ci: "passing" })])), "All clear");
    assert.equal(title(status([repo()])), "All clear", "a repo without checks isn't a failure");
    assert.equal(title(status([repo()]), false), "Not connected");
    assert.equal(title(status([repo()]), true, NOW + 11 * 60_000), "Not sure", "stale");
    assert.equal(title(status([repo({ t3: { data: null, at: null, error: null } })])), "Reading…");
    assert.equal(title(status([repo({ github: { ...ok(null as never), error: "gh: not signed in" } })])), "Not sure");
    assert.equal(title(status([repo({ prs: [pr(1, "conflict")] })])), "Nothing urgent");
    assert.equal(title(status([repo({ prs: [pr(1, "conflict", false)] })])), "All clear", "someone else's PR");
  },

  "a failed read still shows what needs you, from the last good data"() {
    const r = repo({ ci: "failing" });
    const s = status([{ ...r, github: { ...(r.github as NonNullable<JarvisRepo["github"]>), error: "offline" } }]);
    assert.equal(title(s), "1 needs you");
    assert.match(selectProblems(s, NOW)[0].text, /^GitHub couldn't be read: offline$/);
  },

  "needs you: each thing once"() {
    const s = status(
      [
        repo({ name: "a", ci: "failing", chats: [chat("waiting"), chat("failed"), chat("running"), chat("completed")] }),
        repo({ name: "b", chats: [chat("failed", 24 * 4)], hq: { id: "b", agents: [], waiting: ["Michael: 10 MB or 20 MB?"], tasks: [] } }),
      ],
      [
        { label: "x.job", name: "job", schedule: "Daily 04:00", state: "failed", alwaysOn: false, exitCode: 1, log: null },
        { label: "x.off", name: "off", schedule: "At login", state: "off", alwaysOn: false, exitCode: null, log: null },
      ],
    );
    assert.deepEqual(
      selectNeeds(s, NOW).map((n) => `${n.where}: ${n.why}`),
      ["a: Waiting for your answer", "a: Chat failed", "a: Checks failed on the latest commit", "b: HQ agent needs you", "This Mac: Last run failed, exit code 1"],
    );
    assert.equal(title(s), "5 need you");
  },

  "to do: urgent first, your to-dos, then PRs by state"() {
    const r = repo({
      ci: "failing",
      prs: [pr(1, "draft"), pr(2, "conflict"), pr(3, "ready"), pr(4, "ready", false)],
      todos: [
        { id: "t1", text: "Call the bank", at: iso(5), doneAt: null },
        { id: "t2", text: "Buy domain", at: iso(9), doneAt: iso(1) },
      ],
      git: ok({ branch: "feat/x", dirty: 3, ahead: 1, lastCommit: null, days: [], landed: [], onBranch: [{ at: iso(0.5), title: "Start x", pr: null }], checklists: [{ file: "TODO.md", open: 4, next: "Ship it" }] }),
    });
    assert.deepEqual(repoTodo(r, NOW).map((t) => t.title), ["CI is failing on main", "Call the bank", "#3 PR 3", "#2 PR 2", "#1 PR 1", "3 uncommitted files", "1 commit not pushed", "Ship it"]);
    assert.deepEqual(repoDone(r).map((d) => [d.title, d.branch]), [["Start x", "feat/x"], ["Buy domain", undefined]]);
  },

  "done: a squash-merged PR is listed once, newest first"() {
    const r = repo();
    const landed = parseLanded(`${NOW / 1000 - 60}\x1fDirect fix\x1f\x1e\n${NOW / 1000 - 7200}\x1fAdd login (#7)\x1f\x1e\n${NOW / 1000 - 9000}\x1fMerge pull request #5 from me/x\x1fNice title\n\x1e\n`);
    assert.deepEqual(landed.map((l) => [l.title, l.pr]), [["Direct fix", null], ["Add login", 7], ["Nice title", 5]]);
    r.git = ok({ ...(r.git.data as NonNullable<JarvisRepo["git"]["data"]>), landed, branch: "login", onBranch: [{ at: iso(1), title: "New work", pr: null }, { at: iso(3), title: "Login form", pr: null }] });
    r.github = ok({ ...(r.github?.data as never as object), merged: [{ number: 7, title: "Add login", url: "u", branch: "login", at: iso(2) }] } as never);
    assert.deepEqual(repoDone(r).map((d) => d.title), ["Direct fix", "New work", "Add login", "Nice title"]);
  },

  "git: status, checklists, commits per day"() {
    assert.deepEqual(parseStatus("# branch.oid abc\n# branch.head feat/x\n# branch.upstream origin/feat/x\n# branch.ab +2 -5\n1 .M N... a\n? b\n"), { branch: "feat/x", dirty: 2, ahead: 2 });
    assert.deepEqual(parseStatus("# branch.oid abc\n# branch.head main\n"), { branch: "main", dirty: 0, ahead: 0 });
    assert.deepEqual(parseChecklists("GO_LIVE_CHECKLIST.md:29:- [ ] **Stripe**: go live\nGO_LIVE_CHECKLIST.md:30:- [ ] Two\nOLD_DESIGN.md:3:- [ ] nope\n"), [{ file: "GO_LIVE_CHECKLIST.md", open: 2, next: "Stripe: go live" }]);
    const noon = new Date(2026, 11, 20, 12);
    const days = perDay([new Date(2026, 11, 20, 0, 1), new Date(2026, 11, 19, 23, 59), new Date(2026, 11, 7, 1), new Date(2026, 11, 6, 23)].map((d) => d.getTime()), noon);
    assert.deepEqual([days[13], days[12], days[0], days.reduce((a, b) => a + b)], [1, 1, 1, 3]);
  },

  "github: one unreadable repo doesn't hide the others"() {
    const node = { number: 1, title: "t", url: "u", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: null, updatedAt: iso(1), author: { login: "me" }, commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] } } satisfies OverviewPr;
    const good = { url: "https://x", defaultBranchRef: { name: "develop", target: { statusCheckRollup: { state: "ERROR" } } }, open: { totalCount: 1, nodes: [node] }, merged: { nodes: [] }, issues: { totalCount: 0, nodes: [] } };
    const out = parseOverview(["me/good", "me/gone"], JSON.stringify({ data: { viewer: { login: "me" }, r0: good, r1: null }, errors: [{ message: "Could not resolve", path: ["r1"] }] }));
    const a = out.get("me/good");
    assert.ok(a && !(a instanceof Error));
    assert.deepEqual([a.ci, a.defaultBranch, a.prs[0].mine, a.prs[0].state], ["failing", "develop", true, "ready"]);
    assert.ok(out.get("me/gone") instanceof Error);
    assert.throws(() => parseOverview(["a/b"], JSON.stringify({ errors: [{ message: "rate limit" }] })), /rate limit/);

    const state = (over: Partial<OverviewPr>) => prState({ ...node, ...over });
    assert.equal(state({ mergeable: "UNKNOWN", mergeStateStatus: "UNKNOWN" }), "unknown");
    assert.equal(state({ mergeable: "CONFLICTING", mergeStateStatus: "DIRTY" }), "conflict");
    assert.equal(state({ mergeStateStatus: "BLOCKED", commits: { nodes: [{ commit: { statusCheckRollup: null } }] } }), "blocked");
    assert.equal(state({ mergeable: "UNKNOWN", commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] } }), "failing");
    assert.equal(state({ isDraft: true, mergeable: "CONFLICTING" }), "draft");
  },

  "github: two folders with one repo, only one gets its PRs"() {
    const owners = githubOwners([{ path: "/c/shop-refresh", github: "m/shop" }, { path: "/c/shop", github: "m/shop" }, { path: "/c/people", github: "m/hr" }, { path: "/c/local", github: null }]);
    assert.deepEqual([...owners], [["m/hr", "/c/people"], ["m/shop", "/c/shop"]]);
  },

  "launchd: an old exit code doesn't matter while a job runs"() {
    const loaded = parseLaunchctl("PID\tStatus\tLabel\n84363\t75\tcom.acme.gateway\n-\t1\tsg.shop.refresh\n-\t0\tcom.matt.sync\n-\t0\tcom.matt.server\n");
    const state = (Label: string, rest = {}) => toJob({ Label, ...rest }, loaded, "matt");
    assert.equal(state("com.acme.gateway", { KeepAlive: { SuccessfulExit: false } }).state, "running");
    const refresh = state("sg.shop.refresh", { StartCalendarInterval: { Hour: 4, Minute: 0 } });
    assert.deepEqual([refresh.state, refresh.exitCode, refresh.schedule, refresh.name], ["failed", 1, "Daily 04:00", "shop refresh"]);
    assert.deepEqual([state("com.matt.sync", { StartInterval: 300 }).state, state("com.matt.sync", { StartInterval: 300 }).schedule], ["ok", "Every 5 min"]);
    assert.equal(state("com.matt.server", { KeepAlive: true }).state, "failed", "always on, but not running");
    assert.equal(state("com.matt.unloaded", { KeepAlive: true }).state, "off");
  },

  "t3: waiting means waiting for you"() {
    const raw = (id: string, over: Partial<RawThread>): RawThread => ({ threadId: id, title: id, status: "running", model: "m", providerInstanceId: "p", link: "l", settled: false, snoozed: false, waitingForInput: false, updatedAt: new Date().toISOString(), ...over });
    const old = new Date(Date.now() - 5 * 86_400_000).toISOString();
    const list = currentThreads([raw("subagents", { status: "waiting" }), raw("question", { status: "waiting", waitingForInput: true }), raw("midrun", { waitingForInput: true }), raw("settled", { settled: true }), raw("old", { status: "completed", updatedAt: old })]);
    assert.deepEqual(Object.fromEntries(list.map((t) => [t.id, t.status])), { subagents: "running", question: "waiting", midrun: "waiting" });
  },

  "map: nothing overlaps or leaves the picture, for 1 to 11 busy sectors"() {
    for (let n = 1; n <= 11; n += 1)
      for (const size of [1, 3, 12, 30]) {
        const sectors: OrbitSector[] = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `s${i}`, days: [], nodes: Array.from({ length: i % 3 === 1 ? 0 : size }, (_, k) => ({ id: `${k}`, kind: "pr", tone: k === size - 1 ? "failed" : "ok", label: "" })) }));
        const placed = orbitLayout(sectors);
        const dots = placed.flatMap((s) => [{ ...s.hub, r: HUB_R }, ...s.nodes.map((x) => ({ x: x.x, y: x.y, r: NODE_R }))]);
        dots.forEach((a, i) => {
          assert.ok(Math.hypot(a.x - C, a.y - C) + a.r < R.arc, "inside the ring");
          for (const b of dots.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.r + b.r, `${n} sectors of ${size}: overlap`);
        });
        for (const s of placed) if (s.total) assert.ok(s.nodes.some((x) => x.tone === "failed"), "a failure is never folded away");
        assert.ok(placed[n - 1].to <= 360);
      }
  },

  "map: quiet projects stay off it, projects that need you are on it"() {
    const many = Array.from({ length: 14 }, (_, i) => repo({ name: `p${String(i).padStart(2, "0")}`, prs: [pr(1, "ready")] }));
    const s = status([...many, repo({ name: "quiet" }), repo({ name: "zz-broken", ci: "failing" })]);
    const names = orbitSectors(s, NOW).map((x) => x.name);
    assert.equal(names.length, 10);
    assert.ok(names.includes("zz-broken") && !names.includes("quiet"));
    assert.deepEqual(names, [...names].sort());
    const agent = { id: "m", name: "Michael", state: "idle" as const, on: false, needsYou: true, doing: null };
    const [hq] = orbitSectors(status([repo({ name: "hq", hq: { id: "hq", agents: [agent], waiting: ["Michael: add a key"], tasks: [] } })]), NOW);
    assert.deepEqual(hq.nodes.filter((n) => n.kind === "agent").map((n) => n.tone), ["now"]);
  },

  async "loop: never overlaps, refresh mid-read runs once more, stops when nobody watches"() {
    let running = 0;
    let reads = 0;
    let watched = true;
    const loop = new Loop(60_000, async () => {
      assert.equal((running += 1), 1);
      reads += 1;
      await new Promise((r) => setTimeout(r, 20));
      running -= 1;
      if (reads === 3) throw new Error("expected by this test");
    }, () => watched, () => {});
    loop.kick();
    await new Promise((r) => setTimeout(r, 10));
    loop.kick(true);
    loop.kick(true);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(reads, 2);
    loop.kick(true);
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual([reads, loop.busy], [3, false], "a read that throws doesn't jam the loop");
    watched = false;
    loop.stop();
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try {
    await run();
    console.log(`✓ ${name}`);
  } catch (e) {
    failed += 1;
    console.error(`✗ ${name}\n  ${e instanceof Error ? e.message : e}`);
  }
}
if (failed) process.exit(1);
console.log(`${Object.keys(tests).length} passed`);
process.exit(0);
