"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 横にも縦にも長い表の入れ物。
 * 画面の高さに収まる枠の中でスクロールさせ、横のスクロールバーがいつも画面内に見えるようにする。
 * 表の見出し行（thead の th）と、左端の名前の列は sticky で固定しておく（表の側で付ける）。
 * 横に長いときは、上に「← 左へ」「右へ →」のボタンを出す（マウスのホイールでは横に動かしにくいため）。
 */
export default function ScrollFrame({ children, label, step = 7 * 32 }: { children: React.ReactNode; label: string; step?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ wide: false, atStart: true, atEnd: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () =>
      setEdges({
        wide: el.scrollWidth > el.clientWidth + 1,
        atStart: el.scrollLeft <= 1,
        atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
      });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, []);

  const move = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * step, behavior: "smooth" });

  return (
    <div className="space-y-1">
      {edges.wide && (
        <div className="flex items-center justify-end gap-2 text-xs">
          <span className="mr-auto text-muted">表の中でスクロールできます</span>
          <button
            type="button"
            onClick={() => move(-1)}
            disabled={edges.atStart}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 font-bold disabled:opacity-40"
          >
            ← 左へ
          </button>
          <button
            type="button"
            onClick={() => move(1)}
            disabled={edges.atEnd}
            className="rounded-lg border border-line bg-surface px-3 py-1.5 font-bold disabled:opacity-40"
          >
            右へ →
          </button>
        </div>
      )}
      <div
        ref={ref}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="max-h-[70dvh] overflow-auto overscroll-contain rounded-xl border border-line bg-surface"
      >
        {children}
      </div>
    </div>
  );
}
