"use client";

import { useEffect, useState } from "react";
import { formatDateTime, weekdayLabel, weekdayOf } from "@/lib/period";
import { errorMessage, fetchPublishedShiftsByToken } from "@/lib/remote";
import { loadPublishedForStaffLocal, type PublishedShifts } from "@/lib/schedule-store";
import { shiftOrder, shiftTypes, type ShiftCode } from "@/lib/shifts";

type Source = { kind: "demo"; staffId: string } | { kind: "token"; token: string };

/**
 * 職員本人の、確定した勤務（今月以降で、管理者が公開した月）。
 * 希望を出す画面の上に出す。ほかの職員の勤務は見せない。
 */
export default function MyShifts({ source }: { source: Source }) {
  const [list, setList] = useState<PublishedShifts[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = source.kind === "demo" ? source.staffId : source.token;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = source.kind === "demo" ? loadPublishedForStaffLocal(source.staffId) : await fetchPublishedShiftsByToken(source.token);
        if (!cancelled) setList(result);
      } catch (e) {
        if (!cancelled) setError(errorMessage(e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // source は毎回作り直されるので、中身（key）で見る
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.kind, key]);

  if (error) return <p className="rounded-lg bg-ng p-3 text-sm text-ng-ink">確定した勤務を読み込めませんでした。{error}</p>;
  if (!list) return null;
  if (list.length === 0) {
    return (
      <section className="rounded-xl border border-line bg-surface p-4 text-sm text-muted" aria-label="確定した勤務">
        確定した勤務表はまだありません。管理者が公開すると、ここに自分の勤務が出ます。
      </section>
    );
  }
  return (
    <div className="space-y-4">
      {list.map((p) => (
        <MonthCalendar key={p.period.key} published={p} />
      ))}
    </div>
  );
}

function MonthCalendar({ published }: { published: PublishedShifts }) {
  const { period, shifts } = published;
  const leading = weekdayOf(period, 1);
  const count = (codes: string[]) => Object.values(shifts).filter((c) => codes.includes(c)).length;
  return (
    <section className="space-y-2 rounded-xl border-2 border-accent bg-surface p-3 sm:p-4" aria-label={`${period.month}月の確定した勤務`}>
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h2 className="text-lg font-bold">
          {period.year}年{period.month}月の勤務（確定）
        </h2>
        <span className="text-xs text-muted">{formatDateTime(published.publishedAt)} 公開</span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {[0, 1, 2, 3, 4, 5, 6].map((w) => (
          <div key={w} className={`py-1 font-bold ${w === 0 ? "text-ng-ink" : w === 6 ? "text-off-ink" : ""}`}>
            {weekdayLabel(w)}
          </div>
        ))}
        {Array.from({ length: leading }, (_, i) => (
          <div key={`b-${i}`} />
        ))}
        {Array.from({ length: period.daysInMonth }, (_, i) => {
          const day = i + 1;
          const code = shifts[day];
          const t = code ? shiftTypes[code] : null;
          return (
            <div
              key={day}
              className={`flex min-h-16 flex-col items-center justify-center rounded-lg border border-line px-0.5 py-1 sm:min-h-20 ${t ? t.className : ""}`}
              aria-label={`${period.month}月${day}日、${t ? t.label : "未定"}`}
            >
              <span className="text-[11px] leading-none">{day}</span>
              <span className="text-base leading-tight font-bold sm:text-lg">{t ? t.symbol : "－"}</span>
              {code && <ShiftTime code={code} />}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted">
        出勤 {count(["early", "day", "late", "night"])}日（夜勤 {count(["night"])}回）・休み {count(["off"])}日
      </p>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
        {shiftOrder
          .filter((c) => c !== "off")
          .map((c) => (
            <li key={c}>
              <span className={`mr-1 rounded px-1 font-bold ${shiftTypes[c].className}`}>{shiftTypes[c].symbol}</span>
              {shiftTypes[c].label}
            </li>
          ))}
      </ul>
    </section>
  );
}

/** マスの中に小さく出す勤務時間（2行）。休みは出さない */
function ShiftTime({ code }: { code: ShiftCode }) {
  const t = shiftTypes[code];
  const fmt = (m: number) => `${m >= 24 * 60 ? "翌" : ""}${Math.floor((m % (24 * 60)) / 60)}:${String(m % 60).padStart(2, "0")}`;
  if (code === "after") return <span className="text-[9px] leading-tight sm:text-[10px]">〜10:00</span>;
  if (t.start === null || t.end === null) return null;
  return (
    <span className="text-center text-[9px] leading-tight sm:text-[10px]">
      {fmt(t.start)}
      <br />〜{fmt(t.end)}
    </span>
  );
}
