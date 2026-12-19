## Implementation plan: Jarvis, the status of everything on one page

Version 2, after critiques by GPT-6.3 Astra (medium) and Gemini Neon. Both said "build with changes"; see the end for what changed.

### What we're building
The home page ("All projects") becomes **Jarvis**: one dark, calm control-center page that answers, for every project, **what has been done, what needs to be done, and what needs you now**. The look comes from the reference video: a radial map with a status dial in the middle, side cards, hover to look, click to keep open.

Today's home page only knows the repos added to HQ (2). `~/code` has 21. Jarvis covers all of them **without adding them to HQ** (adding one starts a team, sandboxes and setup for it).

### What the video shows, and what it becomes here
| Video | Jarvis |
| --- | --- |
| Dial: "All clear, 61 jobs, 0 need you" | Dial: "All clear" or "3 need you", projects, PRs to fix |
| Sectors = job groups, nodes = jobs | Sectors = projects plus "This Mac"; nodes = T3 chats, your open PRs, HQ agents, main-branch CI; launchd jobs on This Mac |
| Outer ticks = runs per hour | Outer ticks = commits per day, last 14 days |
| Next up | **Needs you**, with the reason inline |
| Project progress | **Your pull requests**: ready to merge, to fix, the rest |
| Running now | Running chats, HQ agents, always-on jobs |
| Projects, commits per day | **Projects**: all of them; each row shows the last thing done and the next thing to do, and opens to the full Done and To do lists |

### Done and To do, per project
**Done** (newest first, always shown even if old): what landed on the default branch (`git log --first-parent`), merged PRs from GitHub (merged by PR number, so a squash merge isn't listed twice), to-dos you ticked.

**To do**, in this order, each item listed once:
1. *Now* (counted in the dial): a T3 chat needs your answer; an HQ agent asks, or has an open action item, access request, blocked request or failed session; default-branch CI fails; a T3 chat failed in the last 3 days.
2. Your own to-dos, typed on the page. 10 of 21 projects record no to-dos anywhere, so without this they'd be blank. Saved in `~/.matthq/todos.json`.
3. Your open PRs: ready to merge, then to fix (conflicts, failing checks, changes requested), then draft, checking, blocked.
4. HQ board tasks that aren't done.
5. Work not pushed: uncommitted files, commits ahead of the branch's remote.
6. Open GitHub issues.
7. Unticked boxes in top-level checklist files (name has todo, checklist, progress, roadmap or readme), one line per file. Old design docs are full of stale boxes, so other files are skipped.

A failed launchd job is also "now", under This Mac. Other people's PRs are only a number.

### The dial never lies
- The number is the *now* items. Under it: "N PRs to fix". **"All clear" needs zero of both, every source read without error in the last 10 minutes, and a live connection.** With PRs to fix but nothing urgent it says "Nothing urgent". Old conflicting PRs (there are 8) aren't in the number, or it would never reach zero.
- Each source keeps its own read time and error **per project**. If a read fails, the last good data stays and the page says which source, and why.

### Data (read-only)
| Source | How |
| --- | --- |
| git | `git --no-optional-locks status --porcelain=v2 --branch`, `git log`; never `fetch` |
| GitHub | one GraphQL query for all repos through `gh` (measured: 11 points of 5,000/hour, 4 s) |
| T3 Code | `t3 thread list --project <repo> --json` (about 1.2 s each) |
| HQ | each project's live snapshot through `selectAttention`'s categories, without its PRs and chats (those come from the sources above) |
| launchd (macOS) | `~/Library/LaunchAgents/*.plist` + `launchctl list` |

- **Projects** = folders in the projects folder whose `.git` is a *folder*, plus HQ's own roots. `~/code` also has 31 linked worktrees (`.git` is a file); they belong to their repo. Rescanned every git read.
- **T3 waiting:** `status: "waiting"` also means "waiting for its own subagents". Only `waitingForInput` means you. Fixed in `server/t3.ts`, so the office's count is fixed too.
- **T3 parent projects:** for a repo T3 doesn't know, the CLI answers with the parent folder's project (here the home folder, the same 10 chats for 6 repos). Chats of the projects folder's own T3 project go to This Mac once. "No T3 Code project matches" means no chats, not an error.
- **GitHub:** one unreadable repo gives partial data and exit code 1, so read stdout first and mark only that repo. CI: `FAILURE` and `ERROR` fail; no checks at all is "no CI", not passing. PR state comes from `mergeable`, `mergeStateStatus`, checks and review; `UNKNOWN` is neither ready nor broken. Two folders with the same GitHub repo: PRs, CI and issues go to the folder named like the repo, else the first by name.
- **launchd:** failed = not running with a non-zero last exit, or always-on and not running. Running jobs ignore the old exit code. Not loaded = "off", not a failure. Plists without a Label and vendor updaters (Google, Apple, Microsoft, Adobe) are skipped. Only label, schedule, state and log path leave the server; never arguments or environment.

### Reading
- Only while a browser has the page open and visible. Each socket is a watcher; closing, hiding or leaving removes it; the client asks again after a reconnect. Last watcher gone: timers stop.
- One loop per source, never overlapping: git 60 s (4 at a time), T3 90 s (3 at a time), GitHub 2 min, launchd 60 s. **Refresh** runs all of them now, or once more if one is mid-read.
- Results are stored by path and joined to the current project list, so a late result for a removed project is dropped.

### Server
`server/jarvis.ts` (projects, loops, status), `server/launchd.ts`, `server/todos.ts`, `fetchOverview` in `server/github.ts`, `listThreads` in `server/t3.ts`; HQ-wide commands `watchJarvis`, `refreshJarvis`, `addTodo`, `setTodo` in `server/http.ts`. To-do commands only accept a project path Jarvis already lists.

### Browser
- `src/data/jarvis.ts`: types and every rule above, as pure functions.
- `src/ui/jarvis/`: page, orbit (SVG) with a pure `orbitLayout`, popover, cards, own stylesheet. The pixel office doesn't change. Inter, already bundled.
- Map: projects with nodes or something for you, most recent work wins, at most 10 plus This Mac, in name order so they don't jump. Nodes per sector are capped so they never overlap, then "+N". All projects are in the Projects card.
- Popover: hover or focus shows it, click pins it, Esc closes it before closing the page. Links are also on the cards, so nothing needs a popover.
- Phones: no map; dial text, then the cards in one column.
- Opens on load (unless the link is to one project), also with 0 or 1 HQ projects; with 0 the Add project window opens but can be closed. Keeps `.home-page` (body width rule). Demo data for `pnpm dev`, opened from the logo.
- Status never by colour alone; `prefers-reduced-motion` respected.

### Build order
1. Types, rules, layout + `scripts/jarvis-test.ts` (tsx, added to CI).
2. Server. 3. Page. 4. README and how-it-works.
5. Live test on an isolated HQ (own `HOME` and port, throwaway project, so it can't message real agents): compare with `git`, `gh`, `t3` and `launchctl` run by hand. Then build and restart the launchd HQ.

**Done when:** all 21 repos are on the page with what's done and what's next, matching those tools; anything failing or waiting is in Needs you; a source that can't be read says so.

### Not in this plan
AI quotas (T3's CLI doesn't expose them), CPU/RAM/disk/Docker/website pings, talking to Jarvis, notifications, and starting, stopping or merging from Jarvis.

### What the critiques changed
- Both: linked worktrees counted as projects; `waiting` isn't always you; T3 errors hidden as "no chats"; zero-project and demo gates; Esc, reconnect and watcher cleanup; HQ counts doubled; launchd states; links outside popovers.
- Neon: T3's parent-project fallback; teammates' PRs off the map; projects without nodes off the map; one T3 loop instead of two; failure reasons inline.
- Astra: freshness per project and source; `mergeStateStatus`; no checks isn't passing; last commit read separately; data minimization for plists.
- Not taken: conflicts in the dial's number (Astra), because old PRs would keep it from ever clearing. They're the dial's second line and block "All clear" instead.
