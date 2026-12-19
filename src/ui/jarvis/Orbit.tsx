import { useState } from "react";
import type { Headline, NodeTone, OrbitSector } from "../../data/jarvis";
import { PATHS } from "./icons";
import { arcPath, C, HUB_R, NODE_R, orbitLayout, point, R, SIZE, type PlacedSector } from "./orbitLayout";
import type { Bind } from "./Popover";

export const TONES: { tone: NodeTone; label: string; mark: string }[] = [
  { tone: "failed", label: "Failed or to fix", mark: "full" },
  { tone: "now", label: "Needs you", mark: "full" },
  { tone: "running", label: "Running", mark: "full" },
  { tone: "ok", label: "OK", mark: "" },
  { tone: "idle", label: "Idle", mark: "dash" },
];

const initials = (name: string) => {
  const words = name.split(/[^a-z0-9]+/i).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
};

/** Commits per day, as ticks around the sector's edge. */
function Ticks({ s }: { s: PlacedSector }) {
  const max = Math.max(4, ...s.days);
  const pad = 1.2;
  const step = (s.to - s.from - pad * 2) / Math.max(1, s.days.length - 1);
  return (
    <>
      {s.days.map((n, i) => {
        const angle = s.from + pad + i * step;
        const a = point(angle, R.tick);
        const b = point(angle, R.tick + (n ? 5 + (n / max) * 17 : 3));
        return <line key={i} className={`tick ${n ? "" : "zero"}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
      })}
    </>
  );
}

function wedge(s: PlacedSector) {
  const inner = arcPath(s.from, s.to, R.hub + 24, true).replace("M", "L");
  return `${arcPath(s.from, s.to, R.arc)}${inner}Z`;
}

/** The ring around the dial: how much of everything is failing, running, fine… */
function Share({ counts }: { counts: Record<NodeTone, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  let at = 0;
  return (
    <>
      {TONES.filter((t) => counts[t.tone]).map(({ tone }) => {
        const from = at;
        at += (counts[tone] / total) * 360;
        // A full circle can't be drawn as one arc.
        return <path key={tone} className={`tone-${tone}`} d={arcPath(from + 1.5, Math.min(at - 1.5, from + 358), R.dial - 8)} fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" />;
      })}
    </>
  );
}

export function Orbit({ sectors, headline, sub, projects, bind }: { sectors: OrbitSector[]; headline: Headline; sub: string; projects: number; bind: Bind }) {
  const [on, setOn] = useState<string | null>(null);
  const placed = orbitLayout(sectors);
  const counts: Record<NodeTone, number> = { failed: 0, now: 0, running: 0, ok: 0, idle: 0 };
  for (const s of sectors) for (const n of s.nodes) counts[n.tone] += 1;

  // Two names can share initials: take the third letter instead.
  const hubText = (s: OrbitSector) => (sectors.some((o) => o.id !== s.id && initials(o.name) === initials(s.name)) ? (s.name[0] + (s.name[2] ?? "")).toUpperCase() : initials(s.name));

  return (
    <div>
      <svg className="jv-orbit" viewBox={`0 0 ${SIZE} ${SIZE}`} role="group" aria-label="Map of your projects">
        <defs>
          <radialGradient id="jv-dial">
            <stop offset="0%" stopColor="#164350" />
            <stop offset="100%" stopColor="#0c2731" />
          </radialGradient>
        </defs>
        {placed.map((s, i) => {
          const flip = s.mid > 90 && s.mid < 270;
          const fits = Math.max(4, Math.floor((((s.to - s.from) * Math.PI) / 180) * R.label / 7.4));
          const edge = point(s.mid, R.dial);
          return (
            <g key={s.id} className={`sector ${on === s.id ? "on" : ""}`} onPointerEnter={() => setOn(s.id)} onPointerLeave={() => setOn(null)}>
              <path className="wedge" d={wedge(s)} />
              <path className="arc" d={arcPath(s.from, s.to, R.arc)} />
              <Ticks s={s} />
              <path id={`jv-label-${i}`} d={arcPath(s.from - 4, s.to + 4, flip ? R.label + 9 : R.label, flip)} fill="none" />
              <text className="name">
                <textPath href={`#jv-label-${i}`} startOffset="50%" textAnchor="middle">
                  {s.name.length > fits ? `${s.name.slice(0, fits - 1)}…` : s.name}
                </textPath>
              </text>
              <line className="link" x1={edge.x} y1={edge.y} x2={s.hub.x} y2={s.hub.y} strokeWidth={4} />
              {s.nodes.map((n) => (
                <path key={n.id} className="link" d={`M${s.hub.x} ${s.hub.y}Q${(s.hub.x + n.x) / 2 + (n.y - s.hub.y) * 0.12} ${(s.hub.y + n.y) / 2 - (n.x - s.hub.x) * 0.12} ${n.x} ${n.y}`} />
              ))}
              {s.nodes.map((n) => (
                <g key={n.id} className={`hit node tone-${n.tone} ${n.kind}`} transform={`translate(${n.x} ${n.y})`} {...bind(n.kind === "more" ? { kind: "sector", id: s.id } : { kind: "node", sector: s.id, id: n.id }, n.label)}>
                  {(n.tone === "failed" || n.tone === "running" || n.tone === "now") && <circle className="halo" r={NODE_R + 5} />}
                  <circle className="ring" r={NODE_R} />
                  {n.kind === "more" ? <text>{n.label}</text> : <path className="glyph" d={PATHS[n.kind]} transform="translate(-7.2 -7.2) scale(0.6)" />}
                </g>
              ))}
              <g className="hit" transform={`translate(${s.hub.x} ${s.hub.y})`} {...bind({ kind: "sector", id: s.id }, s.name)}>
                <circle className="hub ring" r={HUB_R} />
                {s.id === "mac" ? <path d={PATHS.mac} transform="translate(-9.6 -9.6) scale(0.8)" stroke="#e8f4f6" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" /> : <text className="hub-text">{hubText(s)}</text>}
              </g>
            </g>
          );
        })}
        <circle className="dial" cx={C} cy={C} r={R.dial} />
        {sectors.length > 0 && <Share counts={counts} />}
        <text className="dial-sub" x={C} y={C - 30}>
          {projects} projects
        </text>
        <text className={`dial-title ${headline.title.length > 11 ? "long" : ""}`} x={C} y={C + 6}>
          {headline.title}
        </text>
        <text className="dial-sub" x={C} y={C + 32}>
          {sub}
        </text>
      </svg>
      <div className="jv-legend">
        {TONES.map(({ tone, label, mark }) => (
          <span key={tone}>
            <i className={`tone-${tone} ${mark}`} /> {label} <b>{counts[tone]}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
