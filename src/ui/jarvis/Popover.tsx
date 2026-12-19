// Hover or focus to look, click to keep it open.

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type FocusEvent, type ReactNode } from "react";

export type PopTarget = { kind: "node"; sector: string; id: string } | { kind: "sector"; id: string };

interface Pop {
  target: PopTarget;
  anchor: DOMRect;
  pinned: boolean;
}

export type Bind = ReturnType<typeof usePopover>["bind"];

export function usePopover() {
  const [pop, setPop] = useState<Pop | null>(null);
  const close = () => setPop(null);
  const pinned = pop?.pinned ?? false;

  useEffect(() => {
    if (!pinned) return;
    // Before the page's own Escape, which closes the page.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      close();
    };
    const onDown = (e: globalThis.PointerEvent) => !(e.target as Element).closest(".jv-pop, .hit") && close();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [pinned]);

  const look = (target: PopTarget, el: Element) => setPop((p) => (p?.pinned ? p : { target, anchor: el.getBoundingClientRect(), pinned: false }));
  const leave = () => setPop((p) => (p?.pinned ? p : null));
  const pin = (target: PopTarget, el: Element) => setPop({ target, anchor: el.getBoundingClientRect(), pinned: true });

  /** Makes an SVG group open the popover for `target`. */
  const bind = (target: PopTarget, label: string) => ({
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    onPointerEnter: (e: PointerEvent) => e.pointerType === "mouse" && look(target, e.currentTarget),
    onPointerLeave: leave,
    onFocus: (e: FocusEvent) => e.currentTarget.matches(":focus-visible") && look(target, e.currentTarget),
    onBlur: leave,
    onClick: (e: MouseEvent) => pin(target, e.currentTarget),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      pin(target, e.currentTarget);
    },
  });

  return { pop, bind, close };
}

export function Popover({ pop, title, onClose, children }: { pop: Pop; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Beside its mark, on whichever side has room.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { anchor } = pop;
    const { offsetWidth: w, offsetHeight: h } = el;
    const right = anchor.right + 12;
    const left = right + w + 12 <= window.innerWidth ? right : Math.max(12, anchor.left - w - 12);
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(12, Math.min(window.innerHeight - h - 12, anchor.top + anchor.height / 2 - h / 2))}px`;
  });
  return (
    <div ref={ref} className={`jv-pop ${pop.pinned ? "pinned" : ""}`} role={pop.pinned ? "dialog" : "tooltip"} aria-label={title}>
      <header>
        <b>{title}</b>
        {pop.pinned && (
          <button className="x" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        )}
      </header>
      {children}
    </div>
  );
}
