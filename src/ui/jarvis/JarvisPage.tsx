// Jarvis, HQ's home page: every project on this machine, what's been done, what's next and what needs you.

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  isLive,
  jobProblem,
  lastActive,
  myPrs,
  orbitSectors,
  PR_LABEL,
  prTone,
  repoDone,
  repoTodo,
  selectHeadline,
  selectNeeds,
  selectProblems,
  stillReading,
  type Headline,
  type JarvisRepo,
  type JarvisStatus,
  type MacJob,
  type Source,
} from "../../data/jarvis";
import type { T3Thread } from "../../data/types";
import { officeActions, useOffice } from "../../store/office";
import { ui } from "../../store/ui";
import { t3Style } from "../../theme/tokens";
import { ago, useIsPhone, useNow, useT3Link } from "../kit";
import { Icon, iconFor } from "./icons";
import "./jarvis.css";
import { Orbit } from "./Orbit";
import { Popover, usePopover } from "./Popover";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const external = { target: "_blank", rel: "noreferrer" };

/** "3h ago" for the last week, then the date. */
function when(iso: string, now: number) {
  if (now - Date.parse(iso) < 7 * 86_400_000) return `${ago(iso, now)} ago`;
  const d = new Date(iso);
  return d.toLocaleDateString([], { day: "numeric", month: "short", ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
}

/** The oldest of the latest reads: everything on the page is at least this fresh. */
function readAt(s: JarvisStatus): string | null {
  const sources: (Source<unknown> | null)[] = [s.jobs, s.chats, ...s.repos.flatMap((r) => [r.git, r.github, r.t3])];
  return sources.flatMap((x) => (x?.at ? [x.at] : [])).sort()[0] ?? null;
}

function openOffice(id: string) {
  ui.closeHome();
  if (id !== useOffice.getState().projectId) officeActions.selectProject(id);
}

/** A row that links somewhere, does something, or just shows. */
function Row({ href, onClick, icon, tone, title, sub, right }: { href?: ReturnType<ReturnType<typeof useT3Link>>; onClick?: () => void; icon: ReactNode; tone: string; title: string; sub: string; right?: string }) {
  const body = (
    <>
      <span className={`jv-badge tone-${tone}`}>{icon}</span>
      <span className="t">
        <b title={title}>{title}</b>
        <small>{sub}</small>
      </span>
      {right && <span className="when">{right}</span>}
    </>
  );
  if (href)
    return (
      <a className="jv-row" {...href}>
        {body}
      </a>
    );
  if (onClick)
    return (
      <button className="jv-row" onClick={onClick}>
        {body}
      </button>
    );
  return <div className="jv-row">{body}</div>;
}

/** The first few rows, and a button for the rest. */
function Rows({ items, first }: { items: ReactNode[]; first: number }) {
  const [all, setAll] = useState(false);
  return (
    <>
      {all ? items : items.slice(0, first)}
      {items.length > first && (
        <button className="jv-btn wide" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}

function NeedsCard({ s, now }: { s: JarvisStatus; now: number }) {
  const t3Link = useT3Link();
  const needs = selectNeeds(s, now);
  const office = (path: string | null) => s.repos.find((r) => r.path === path)?.hq?.id;
  return (
    <section className="jv-card">
      <header>
        <h2>Needs you</h2>
        {needs.length > 0 && <span className="jv-soft">{needs.length}</span>}
      </header>
      {selectProblems(s, now).map((p) => (
        <p key={p.source} className="jv-problem">
          <Icon name="warn" /> {p.text}
        </p>
      ))}
      {needs.length === 0 && <p className="jv-soft">Nothing right now.</p>}
      <Rows
        first={6}
        items={needs.map((n) => {
          const hq = n.key.startsWith("hq:") ? office(n.path) : undefined;
          const props = { icon: <Icon name={iconFor(n.key)} />, tone: n.why === "Waiting for your answer" || hq ? "now" : "failed", title: n.title, sub: `${n.where} · ${n.why}`, right: n.at ? when(n.at, now) : undefined };
          const href = n.href ? (n.chat ? t3Link(n.href) : { href: n.href, ...external }) : undefined;
          return <Row key={`${n.where}:${n.key}`} {...props} href={href} onClick={hq ? () => openOffice(hq) : undefined} />;
        })}
      />
    </section>
  );
}

function PrsCard({ s, now }: { s: JarvisStatus; now: number }) {
  const prs = s.repos.flatMap((r) => myPrs(r).map((p) => ({ r, p })));
  const order = { ready: 0, fix: 1, open: 2, now: 3, quiet: 4 };
  prs.sort((a, b) => order[prTone(a.p)] - order[prTone(b.p)] || b.p.updatedAt.localeCompare(a.p.updatedAt));
  const count = (tone: string) => prs.filter((x) => prTone(x.p) === tone).length;
  if (!prs.length) return null;
  return (
    <section className="jv-card">
      <header>
        <h2>Your pull requests</h2>
        <span className="jv-soft">
          {count("ready")} ready, {count("fix")} to fix
        </span>
      </header>
      <Rows
        first={5}
        items={prs.map(({ r, p }) => (
          <Row key={p.url} href={{ href: p.url, ...external }} icon={<Icon name="pr" />} tone={prTone(p)} title={p.title} sub={`${r.name} #${p.number} · ${PR_LABEL[p.state]}`} right={when(p.updatedAt, now)} />
        ))}
      />
    </section>
  );
}

function RunningCard({ s }: { s: JarvisStatus }) {
  const t3Link = useT3Link();
  const chats = [...s.repos.map((r) => ({ where: r.name, list: r.t3?.data ?? [] })), { where: "This Mac", list: s.chats?.data ?? [] }].flatMap(({ where, list }) => list.filter(isLive).map((t) => ({ where, t })));
  const agents = s.repos.flatMap((r) => (r.hq?.agents ?? []).filter((a) => a.on && a.state === "working").map((a) => ({ r, a })));
  const jobs = (s.jobs?.data ?? []).filter((j) => j.state === "running");
  const total = chats.length + agents.length + jobs.length;
  return (
    <section className="jv-card">
      <header>
        <h2>Running now</h2>
        <span className="jv-soft">{total}</span>
      </header>
      <div className="jv-chips">
        {chats.map(({ where, t }) => (
          <a key={t.id} className="jv-chip" {...t3Link(t.link)}>
            <Icon name="chat" /> <span>{t.title}</span> <em>{where}</em>
          </a>
        ))}
        {agents.map(({ r, a }) => (
          <button key={`${r.path}:${a.id}`} className="jv-chip" onClick={() => r.hq && openOffice(r.hq.id)}>
            <Icon name="agent" /> <span>{a.doing ? `${a.name}: ${a.doing}` : a.name}</span> <em>{r.name}</em>
          </button>
        ))}
        {jobs.map((j) => (
          <div key={j.label} className="jv-chip">
            <Icon name="job" /> <span>{j.name}</span> <em>{j.schedule}</em>
          </div>
        ))}
        {total === 0 && <p className="jv-soft">Nothing.</p>}
      </div>
    </section>
  );
}

function Spark({ days }: { days: number[] }) {
  const max = Math.max(4, ...days);
  const week = days.slice(-7).reduce((a, b) => a + b, 0);
  return (
    <div className="jv-spark" title={`${plural(week, "commit")} in 7 days, ${plural(days.reduce((a, b) => a + b, 0), "commit")} in 14`}>
      {days.map((n, i) => (
        <i key={i} className={n ? "" : "zero"} style={n ? { height: `${15 + (n / max) * 85}%` } : undefined} />
      ))}
    </div>
  );
}

function AddTodo({ path }: { path: string }) {
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    officeActions.addTodo(path, text);
    setText("");
  };
  return (
    <form className="jv-add" onSubmit={submit}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a to-do" aria-label="Add a to-do" maxLength={300} />
      <button className="jv-btn" type="submit" disabled={!text.trim()}>
        Add
      </button>
    </form>
  );
}

/** Why there's nothing to show: not read yet, failed, or really nothing. */
const empty = (r: JarvisRepo, nothing: string) => (r.git.data ? nothing : (r.git.error ?? "Reading…"));

function ProjectDetails({ r, now }: { r: JarvisRepo; now: number }) {
  const t3Link = useT3Link();
  const todo = repoTodo(r, now);
  const done = repoDone(r).slice(0, 10);
  const git = r.git.data;
  const gh = r.github?.data;
  const others = gh ? gh.openPrs - gh.prs.filter((p) => p.mine).length : 0;
  return (
    <div className="jv-open">
      <div>
        <h3>Done</h3>
        {done.length === 0 && <p className="jv-soft">{empty(r, "Nothing yet")}</p>}
        <ul>
          {done.map((d) => (
            <li key={d.key} className="jv-item">
              {d.todoId ? <input type="checkbox" checked aria-label={`Not done: ${d.title}`} onChange={() => officeActions.setTodo(r.path, d.todoId as string, "open")} /> : <Icon name="check" className="shrink-0 translate-y-[3px] text-[var(--run)]" />}
              <span className="t">
                {d.href ? (
                  <a href={d.href} {...external}>
                    {d.title}
                  </a>
                ) : (
                  d.title
                )}
                {d.branch && <small>Not merged, on {d.branch}</small>}
              </span>
              <span className="when">{when(d.at, now)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3>To do</h3>
        {todo.length === 0 && <p className="jv-soft">{empty(r, "Nothing recorded")}</p>}
        <ul>
          {todo.map((t) => (
            <li key={t.key} className="jv-item">
              {t.todoId ? <input type="checkbox" checked={false} aria-label={`Done: ${t.title}`} onChange={() => officeActions.setTodo(r.path, t.todoId as string, "done")} /> : <span className={`dot tone-${t.tone}`} />}
              <span className="t">
                {t.href ? <a {...(t.chat ? t3Link(t.href) : { href: t.href, ...external })}>{t.title}</a> : t.title}
                {!t.todoId && <small>{t.why}</small>}
              </span>
              {t.todoId && (
                <button className="x" aria-label={`Remove: ${t.title}`} onClick={() => officeActions.setTodo(r.path, t.todoId as string, "removed")}>
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
        <AddTodo path={r.path} />
      </div>
      <div className="jv-links">
        {r.hq && (
          <button className="jv-btn small" onClick={() => r.hq && openOffice(r.hq.id)}>
            Open office
          </button>
        )}
        {gh && (
          <a className="jv-btn small" href={gh.url} {...external}>
            GitHub
          </a>
        )}
        {(r.t3?.data ?? []).map((t) => (
          <a key={t.id} className="jv-btn small max-w-full" {...t3Link(t.link)}>
            <Icon name="chat" className="shrink-0" /> <span className="truncate">{t.title}</span> <span className="jv-soft">{t3Style(t.status).label}</span>
          </a>
        ))}
        {git && <span>On {git.branch}</span>}
        {others > 0 && <span>{plural(others, "PR")} by others</span>}
      </div>
    </div>
  );
}

function ProjectsCard({ s, now, open, setOpen }: { s: JarvisStatus; now: number; open: string | null; setOpen: (path: string | null) => void }) {
  const repos = [...s.repos].sort((a, b) => lastActive(b) - lastActive(a) || a.name.localeCompare(b.name));
  return (
    <section className="jv-card">
      <header>
        <h2>Projects</h2>
        <span className="jv-soft">{repos.length}</span>
      </header>
      <div className="jv-cols">
        <span>Project</span>
        <span>Last done</span>
        <span>To do next</span>
        <span className="text-right">Commits, 14 days</span>
      </div>
      {repos.map((r) => {
        const todo = repoTodo(r, now);
        const done = repoDone(r)[0];
        const active = lastActive(r);
        return (
          <article key={r.path} id={`jv-${r.path}`} className="jv-proj">
            <button aria-expanded={open === r.path} onClick={() => setOpen(open === r.path ? null : r.path)}>
              <div className="jv-cell">
                <b>{r.name}</b>
                <small>{active ? `Active ${when(new Date(active).toISOString(), now)}` : empty(r, "No commits yet")}</small>
              </div>
              <div className="jv-cell done">
                <p>{done?.title ?? empty(r, "Nothing yet")}</p>
                {done && <small>{when(done.at, now)}{done.branch && `, not merged, on ${done.branch}`}</small>}
              </div>
              <div className="jv-cell next">
                <p className={todo.length ? "" : "jv-soft"}>{todo[0]?.title ?? empty(r, "Nothing recorded")}</p>
                {todo[0] && (
                  <small>
                    <span className={`tone-${todo[0].tone}`}>{todo[0].why}</span>
                    {todo.length > 1 && `, ${todo.length - 1} more`}
                  </small>
                )}
              </div>
              <Spark days={r.git.data?.days ?? []} />
            </button>
            {open === r.path && <ProjectDetails r={r} now={now} />}
          </article>
        );
      })}
    </section>
  );
}

const JOB_STATE: Record<MacJob["state"], { label: string; tone: string }> = { running: { label: "Running", tone: "running" }, ok: { label: "OK", tone: "ok" }, failed: { label: "Failed", tone: "failed" }, off: { label: "Off", tone: "idle" } };

function MacCard({ s, now }: { s: JarvisStatus; now: number }) {
  const t3Link = useT3Link();
  const jobs = s.jobs?.data ?? [];
  const chats = s.chats?.data ?? [];
  if (!jobs.length && !chats.length) return null;
  return (
    <section className="jv-card">
      <header>
        <h2>This Mac</h2>
      </header>
      <div className="jv-jobs">
        {jobs.map((j) => (
          <Row key={j.label} icon={<Icon name="job" />} tone={JOB_STATE[j.state].tone} title={j.name} sub={j.state === "failed" ? `${j.schedule} · ${jobProblem(j)}` : j.schedule} right={JOB_STATE[j.state].label} />
        ))}
        {chats.map((t) => (
          <Row key={t.id} href={t3Link(t.link)} icon={<Icon name="chat" />} tone={t.status === "waiting" ? "now" : isLive(t) ? "running" : "ok"} title={t.title} sub={`Chat · ${t3Style(t.status).label}`} right={when(t.updatedAt, now)} />
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- popovers

const Facts = ({ rows }: { rows: [string, string | null | undefined][] }) => (
  <dl>
    {rows.map(([k, v]) =>
      v ? (
        <div key={k} className="contents">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ) : null,
    )}
  </dl>
);

const chatFacts = (t: T3Thread, where: string, now: number): [string, string][] => [["Status", t3Style(t.status).label], ["Project", where], ["Updated", when(t.updatedAt, now)], ["Model", t.model]];

/** One mark on the map, looked up fresh on every render so an open popover stays current. */
function nodeInfo(s: JarvisStatus, sector: string, id: string, now: number, t3Link: ReturnType<typeof useT3Link>): { title: string; body: ReactNode } | null {
  const r = s.repos.find((x) => x.path === sector);
  const [kind, key] = [id.split(":")[0], id.slice(id.indexOf(":") + 1)];
  const where = r?.name ?? "This Mac";
  const link = (label: string, props: { href: string; target?: string; rel?: string }) => (
    <div className="act">
      <a className="jv-btn small" {...props}>
        {label}
      </a>
    </div>
  );
  if (kind === "chat") {
    const t = (r ? r.t3?.data : s.chats?.data)?.find((x) => x.id === key);
    return t ? { title: t.title, body: <><Facts rows={chatFacts(t, where, now)} />{link("Open in T3 Code", t3Link(t.link))}</> } : null;
  }
  if (kind === "job") {
    const j = s.jobs?.data?.find((x) => x.label === key);
    return j ? { title: j.name, body: <Facts rows={[["Status", j.state === "failed" ? jobProblem(j) : JOB_STATE[j.state].label], ["Runs", j.schedule], ["Log", j.log]]} /> } : null;
  }
  if (!r) return null;
  if (kind === "pr") {
    const p = r.github?.data?.prs.find((x) => String(x.number) === key);
    return p ? { title: p.title, body: <><Facts rows={[["Status", PR_LABEL[p.state]], ["Project", `${r.name} #${p.number}`], ["Updated", when(p.updatedAt, now)]]} />{link("Open on GitHub", { href: p.url, ...external })}</> } : null;
  }
  if (kind === "agent") {
    const a = r.hq?.agents.find((x) => x.id === key);
    return a ? { title: a.name, body: <><Facts rows={[["Status", a.needsYou ? "Needs you" : a.on ? { idle: "Idle", working: "Working", "needs-input": "Needs you", "in-review": "In review", "review-passed": "Review passed" }[a.state] : "Off"], ["Project", r.name], ["Doing", a.doing]]} /><div className="act"><button className="jv-btn small" onClick={() => r.hq && openOffice(r.hq.id)}>Open office</button></div></> } : null;
  }
  const gh = r.github?.data;
  return gh ? { title: `CI on ${gh.defaultBranch}`, body: <><Facts rows={[["Status", { passing: "Passing", failing: "Failing", running: "Running" }[gh.ci ?? "passing"]], ["Project", r.name]]} />{link("Open on GitHub", { href: `${gh.url}/actions`, ...external })}</> } : null;
}

// ---------------------------------------------------------------- page

const dialSub = (h: Headline, s: JarvisStatus | null) => (h.needs && s && stillReading(s) ? "Still reading…" : h.toFix ? `${plural(h.toFix, "PR")} to fix` : h.needs ? "No PRs to fix" : "");

export function JarvisPage() {
  const s = useOffice((x) => x.jarvis);
  const connected = useOffice((x) => x.connection === "open" || !x.live);
  const hasProject = useOffice((x) => x.snap !== null);
  const live = useOffice((x) => x.live);
  const now = useNow(10_000);
  const phone = useIsPhone();
  const t3Link = useT3Link();
  const [open, setOpen] = useState<string | null>(null);
  const { pop, bind, close } = usePopover();

  // HQ only reads the projects while this page is open and visible.
  useEffect(() => {
    const tell = () => officeActions.watchJarvis(!document.hidden);
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => {
      document.removeEventListener("visibilitychange", tell);
      officeActions.watchJarvis(false);
    };
  }, []);

  const headline = selectHeadline(s, connected, now);
  const readIso = s && readAt(s);
  const read = readIso && `Read ${new Date(readIso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  const show = (path: string) => {
    close();
    setOpen(path);
    requestAnimationFrame(() => document.getElementById(`jv-${path}`)?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const popover = () => {
    if (!pop || !s) return null;
    const { target } = pop;
    const path = target.kind === "node" ? target.sector : target.id;
    if (target.kind === "node") {
      const info = nodeInfo(s, path, target.id, now, t3Link);
      return info && <Popover pop={pop} title={info.title} onClose={close}>{info.body}</Popover>;
    }
    const r = s.repos.find((x) => x.path === path);
    if (!r) {
      const jobs = s.jobs?.data ?? [];
      return (
        <Popover pop={pop} title="This Mac" onClose={close}>
          <Facts rows={[["Jobs", String(jobs.length)], ["Running", String(jobs.filter((j) => j.state === "running").length)], ["Failed", String(jobs.filter((j) => j.state === "failed").length)], ["Chats", String(s.chats?.data?.length ?? 0)]]} />
        </Popover>
      );
    }
    const todo = repoTodo(r, now);
    const done = repoDone(r)[0];
    return (
      <Popover pop={pop} title={r.name} onClose={close}>
        <Facts
          rows={[
            ["Last done", done && `${done.title}, ${when(done.at, now)}`],
            ["To do next", todo[0]?.title],
            ["To do", String(todo.length)],
            ["Branch", r.git.data?.branch],
            ["Commits, 7 days", String((r.git.data?.days ?? []).slice(-7).reduce((a, b) => a + b, 0))],
          ]}
        />
        <div className="act">
          <button className="jv-btn small" onClick={() => show(r.path)}>
            Show done and to do
          </button>
        </div>
      </Popover>
    );
  };

  return (
    <div className="jarvis home-page" role="dialog" aria-modal="true" aria-label="Jarvis">
      <div className="jv-wrap">
        <header className="jv-head">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="var(--ok)" aria-hidden>
            <circle cx="14" cy="14" r="12" strokeWidth="1.6" />
            <circle cx="14" cy="14" r="5.5" strokeWidth="1.6" />
            <circle cx="22" cy="6" r="2.6" fill="var(--warn)" stroke="var(--bg)" strokeWidth="1.5" />
          </svg>
          <h1>Jarvis</h1>
          <span className="jv-read">{!phone && read}</span>
          <button className="jv-btn icon" aria-label="Refresh" title="Refresh" onClick={() => officeActions.refreshJarvis()}>
            <Icon name="refresh" className={s?.reading ? "jv-spin" : ""} />
          </button>
          {live && (
            <button className="jv-btn" onClick={() => ui.openAddProject()}>
              + Add{!phone && " project"}
            </button>
          )}
          {hasProject && (
            <button className="jv-btn" onClick={() => ui.closeHome()}>
              Office
            </button>
          )}
        </header>

        <div className="jv-top">
          {phone ? (
            <section className="jv-card jv-dial-card" aria-live="polite">
              <span className="jv-soft">{s?.repos.length ?? 0} projects</span>
              <strong>{headline.title}</strong>
              <span className="jv-soft">{[dialSub(headline, s), read].filter(Boolean).join(" · ")}</span>
            </section>
          ) : (
            <Orbit sectors={s ? orbitSectors(s, now) : []} headline={headline} sub={dialSub(headline, s)} projects={s?.repos.length ?? 0} bind={bind} />
          )}
          {s && (
            <div className="jv-side">
              <NeedsCard s={s} now={now} />
              <PrsCard s={s} now={now} />
            </div>
          )}
        </div>
        {s && (
          <>
            <RunningCard s={s} />
            <ProjectsCard s={s} now={now} open={open} setOpen={setOpen} />
            <MacCard s={s} now={now} />
          </>
        )}
      </div>
      {popover()}
    </div>
  );
}
