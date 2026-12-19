// Where everything on Jarvis's map goes. Pure maths, tested by scripts/jarvis-test.ts.
// Angles are degrees clockwise from the top.

import type { OrbitNode, OrbitSector } from "../../data/jarvis";

export const SIZE = 720;
export const C = SIZE / 2;
export const R = { dial: 92, hub: 148, inner: 203, outer: 248, arc: 280, tick: 288, label: 326 };
export const HUB_R = 21;
export const NODE_R = 13;

const GAP = 3; // between sectors
const MIN_SPAN = 19; // a hub's own width
const STEP = 4.6; // closest two neighbours can be (they alternate between the two rings)
const MAX_STEP = 11;

export interface PlacedNode extends OrbitNode {
  x: number;
  y: number;
}

export interface PlacedSector {
  id: string;
  name: string;
  from: number;
  to: number;
  mid: number;
  hub: { x: number; y: number };
  nodes: PlacedNode[];
  /** Nodes before any were folded into "+N". */
  total: number;
  days: number[];
}

export function point(angle: number, r: number) {
  const a = (angle * Math.PI) / 180;
  return { x: C + r * Math.sin(a), y: C - r * Math.cos(a) };
}

const spanFor = (n: number) => Math.max(MIN_SPAN, n * STEP + 2);

export function orbitLayout(sectors: OrbitSector[]): PlacedSector[] {
  if (!sectors.length) return [];
  const room = 360 - GAP * sectors.length;
  // Show as many nodes per sector as fit; the same cap for all, so no project looks quieter than it is.
  let cap = Math.max(...sectors.map((s) => s.nodes.length), 1);
  while (cap > 1 && sectors.reduce((sum, s) => sum + spanFor(Math.min(s.nodes.length, cap)), 0) > room) cap -= 1;

  const shown = sectors.map((s) => {
    if (s.nodes.length <= cap) return s.nodes;
    const hidden = s.nodes.length - (cap - 1);
    // Keep the ones that matter: folding a failure into "+N" would hide it.
    const rank = { failed: 0, now: 0, running: 1, ok: 2, idle: 3 };
    const keep = new Set([...s.nodes].sort((a, b) => rank[a.tone] - rank[b.tone]).slice(0, cap - 1));
    return [...s.nodes.filter((n) => keep.has(n)), { id: "more", kind: "more" as const, tone: "idle" as const, label: `+${hidden}` }];
  });
  const need = shown.map((n) => spanFor(n.length));
  const scale = room / need.reduce((a, b) => a + b, 0);

  let at = 0;
  return sectors.map((s, i) => {
    const span = need[i] * scale;
    const from = at;
    const to = at + span;
    at = to + GAP;
    const mid = (from + to) / 2;
    const nodes = shown[i];
    const step = Math.min(MAX_STEP, span / Math.max(1, nodes.length));
    return {
      id: s.id,
      name: s.name,
      from,
      to,
      mid,
      hub: point(mid, R.hub),
      nodes: nodes.map((n, k) => ({ ...n, ...point(mid + (k - (nodes.length - 1) / 2) * step, k % 2 ? R.inner : R.outer) })),
      total: s.nodes.length,
      days: s.days,
    };
  });
}

/** An SVG arc path at radius `r`; `flip` draws it backwards so text on the bottom half reads upright. */
export function arcPath(from: number, to: number, r: number, flip = false) {
  const [a, b] = flip ? [point(to, r), point(from, r)] : [point(from, r), point(to, r)];
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} ${flip ? 0 : 1} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}
