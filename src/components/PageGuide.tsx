"use client";

import type { ReactNode } from "react";

/**
 * 「このページでできること」。長いページの上に置き、下の区分へ飛べるようにする。
 * 区分には GuideSection を使い、同じ番号と見出しを付ける。
 */
export interface GuideItem {
  /** 飛び先の区分の id */
  id: string;
  label: string;
  /** ひとことの説明 */
  note: string;
}

export function PageGuide({ items }: { items: GuideItem[] }) {
  function jump(id: string) {
    const el = document.getElementById(id);
    if (!el) return;
    // たたんである区分（details）は開いてから飛ぶ
    el.querySelectorAll("details").forEach((d) => (d.open = true));
    if (el instanceof HTMLDetailsElement) el.open = true;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <nav aria-label="このページでできること" className="rounded-xl border-2 border-accent bg-surface p-3 shadow-sm">
      <p className="mb-2 text-sm font-bold text-accent">このページでできること（押すとその場所へ移動します）</p>
      <ol className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
        {items.map((item, i) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              onClick={(e) => {
                e.preventDefault();
                jump(item.id);
                history.replaceState(null, "", `#${item.id}`);
              }}
              className="flex h-full items-start gap-2 rounded-lg bg-background px-3 py-2 hover:bg-accent hover:text-white"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-white">{i + 1}</span>
              <span>
                <span className="block font-bold">{item.label} ↓</span>
                <span className="block text-xs opacity-80">{item.note}</span>
              </span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** ページの中の区分。上の線・番号・見出しで、どこからどこまでかが分かるようにする */
export function GuideSection({
  id,
  number,
  title,
  action,
  children,
}: {
  id: string;
  number: number;
  title: ReactNode;
  /** 見出しの右に置くボタンなど */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4 space-y-3 border-t-4 border-accent pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-title`} className="flex items-center gap-2 text-lg font-bold">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-sm text-white">{number}</span>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
