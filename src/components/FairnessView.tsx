"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import AdminGate, { type AdminContext } from "@/components/AdminGate";
import ScrollFrame from "@/components/ScrollFrame";
import { groupName, groupOrderOf } from "@/lib/demo-data";
import { computeFairnessOverMonths, FAIRNESS_WINDOWS, gapOf, type FairnessRow, type MonthCells } from "@/lib/fairness";
import { useFairnessWindow } from "@/lib/fairness-window";
import { errorMessage } from "@/lib/remote";
import { loadDraft, loadPastSchedules, loadSchedule, previousPeriods } from "@/lib/schedule-store";
import type { ScheduleCells } from "@/lib/shifts";

/**
 * 公平性の画面。
 * 夜勤・土日・早番・遅番の回数や、希望休が通った割合を職員ごとに並べ、偏りを見つけやすくする。
 */
export default function FairnessView({ ctx }: { ctx: AdminContext }) {
  const { period, staff, requests } = ctx;
  const [cells, setCells] = useState<ScheduleCells | null>(null);
  const [fromDraft, setFromDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [windowMonths, setWindowMonths] = useFairnessWindow();
  const [past, setPast] = useState<MonthCells[] | null>(null);
  const [daysOff, setDaysOff] = useState<number | null>(null);

  useEffect(() => {
    loadSchedule(period.key)
      .then((s) => {
        const draft = loadDraft(period.key);
        setFromDraft(draft !== null);
        setCells(draft ?? s.cells);
        setDaysOff(s.daysOff);
      })
      .catch((e) => setError(`勤務表を読み込めませんでした: ${errorMessage(e)}`));
  }, [period.key]);

  useEffect(() => {
    let cancelled = false;
    setPast(null);
    loadPastSchedules(period, windowMonths - 1)
      .then((list) => !cancelled && setPast(list))
      .catch((e) => !cancelled && setError(`前の月の勤務表を読み込めませんでした: ${errorMessage(e)}`));
    return () => {
      cancelled = true;
    };
  }, [period, windowMonths]);

  const summary = useMemo(
    () => (cells && past ? computeFairnessOverMonths([...past, { period, cells, daysOff }], staff, requests) : null),
    [cells, past, staff, requests, period, daysOff],
  );

  if (error) return <p className="rounded-lg bg-ng px-3 py-2 text-sm text-ng-ink">{error}</p>;
  if (!cells || !summary || !past) return <p className="text-sm text-muted">勤務表を読み込んでいます…</p>;

  const filled = Object.values(cells).some((row) => Object.keys(row).length > 0);
  const byId = new Map(summary.rows.map((r) => [r.staffId, r]));
  const maxNights = Math.max(1, ...summary.rows.map((r) => r.nights));
  const maxWeekends = Math.max(1, ...summary.rows.map((r) => r.weekends));
  const months = windowMonths;
  const first = previousPeriods(period, months - 1).at(-1) ?? period;
  const rangeLabel = months === 1 ? `${period.year}年${period.month}月` : `${first.year}年${first.month}月〜${period.year}年${period.month}月`;
  const missing = months - 1 - past.length;
  const unit = months === 1 ? "" : `（${months}か月の合計）`;
  const wishRate = summary.wishes > 0 ? Math.round((summary.wishesGranted / summary.wishes) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold">公平性（{rangeLabel}）</h1>
        <p className="text-sm text-muted">
          負担になりやすい勤務の回数と、希望休が通った割合を職員ごとに比べます。夜勤と土日は、夜勤に入る常勤の介護職員（{summary.peerCount}人）どうしで平均と比べ、
          2回以上多い人を<span className="rounded bg-ng px-1 text-ng-ink">多い</span>、少ない人を<span className="rounded bg-off px-1 text-off-ink">少ない</span>で示します。
        </p>
      </div>

      <section aria-labelledby="fairness-window-title" className="space-y-3 rounded-xl border-2 border-accent bg-surface p-4 shadow-sm">
        <div className="space-y-1">
          <h2 id="fairness-window-title" className="font-bold text-accent">比べる期間を選ぶ（何か月かを通して平等にする）</h2>
          <p className="text-xs text-muted">ここで選んだ期間は、下の表と、勤務表の「自動で作る」の両方に使われます。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="まとめて見る期間">
          {FAIRNESS_WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              role="radio"
              aria-checked={windowMonths === w}
              onClick={() => setWindowMonths(w)}
              className={`rounded-full border-2 px-5 py-2 font-bold ${
                windowMonths === w ? "border-accent bg-accent text-white" : "border-line bg-background"
              }`}
            >
              {windowMonths === w && "✓ "}
              {w === 1 ? "今月だけ" : `直近${w}か月`}
            </button>
          ))}
        </div>
        <p className="text-sm">
          {months === 1
            ? "この月だけで比べます。自動作成も、前の月の偏りは考えずに組みます。"
            : `前の${months - 1}か月の勤務表と合わせて数えます。自動作成も、前の月までに土日や夜勤が多かった人を今月は少なめに、少なかった人を多めにして、${months}か月の合計がそろうように組みます。`}
        </p>
      </section>
      {missing > 0 && (
        <p className="rounded-lg bg-warn px-3 py-2 text-sm text-warn-ink">
          前の{months - 1}か月のうち、{missing}か月分の勤務表が保存されていないので、その月は数えていません。
          {ctx.mode.kind === "demo" && "提出状況の画面の「前の月のサンプル勤務表を入れる」で試せます。"}
        </p>
      )}

      {fromDraft && (
        <p className="rounded-lg bg-warn px-3 py-2 text-sm text-warn-ink">
          勤務表に保存していない変更があるので、変更後の勤務表で数えています。
        </p>
      )}
      {!filled && (
        <p className="rounded-lg bg-warn px-3 py-2 text-sm text-warn-ink">
          この月の勤務表がまだありません。<Link href="/admin/schedule" className="underline">勤務表の画面</Link>で作ると、ここに反映されます。
        </p>
      )}

      <section className="grid gap-3 sm:grid-cols-3" aria-label="まとめ">
        <Stat label={`夜勤の回数${unit || "（夜勤に入る常勤の人）"}`} value={`${summary.nightRange[0]}〜${summary.nightRange[1]}回`} note={`平均 ${summary.nightAvg.toFixed(1)}回・差 ${summary.nightRange[1] - summary.nightRange[0]}回`} warn={summary.nightRange[1] - summary.nightRange[0] >= 2} />
        <Stat label={`土日の出勤${unit || "（夜勤に入る常勤の人）"}`} value={`${summary.weekendRange[0]}〜${summary.weekendRange[1]}日`} note={`平均 ${summary.weekendAvg.toFixed(1)}日・差 ${summary.weekendRange[1] - summary.weekendRange[0]}日`} warn={summary.weekendRange[1] - summary.weekendRange[0] >= 3} />
        <Stat
          label={months === 1 ? "希望休が通った割合" : "希望休が通った割合（今月）"}
          value={wishRate === null ? "—" : `${wishRate}%`}
          note={summary.wishes > 0 ? `${summary.wishes}日のうち${summary.wishesGranted}日` : "提出された希望休はまだありません"}
          warn={wishRate !== null && wishRate < 100}
        />
      </section>

      <section className="space-y-2">
        <ScrollFrame label="職員ごとの公平性" step={200}>
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
            <thead className="text-left text-xs text-muted [&_th]:sticky [&_th]:top-0 [&_th]:z-20 [&_th]:border-b [&_th]:border-line [&_th]:bg-background">
              <tr>
                <th className="left-0 !z-30 px-3 py-2">職員</th>
                <th className="px-3 py-2">夜勤</th>
                <th className="px-3 py-2">土日の出勤</th>
                <th className="px-3 py-2 text-right">早番</th>
                <th className="px-3 py-2 text-right">遅番</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">勤務日数（目安）</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">最長の連勤</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">{months === 1 ? "希望休" : "希望休（今月）"}</th>
              </tr>
            </thead>
            <tbody>
              {groupOrderOf(ctx.units).map((g) => {
                const members = staff.filter((s) => s.unitId === g);
                if (members.length === 0) return null;
                return [
                  <tr key={`h-${g}`} className="bg-background">
                    <th colSpan={8} className="border-t border-line px-3 py-1 text-left text-xs font-bold">
                      <span className="sticky left-3">{groupName(g, ctx.units)}</span>
                    </th>
                  </tr>,
                  ...members.map((s) => {
                    const r = byId.get(s.id)!;
                    return (
                      <tr key={s.id} className="[&>td]:border-t [&>td]:border-line">
                        <td className="sticky left-0 z-10 max-w-36 bg-surface px-3 py-2 sm:max-w-none sm:whitespace-nowrap">
                          <span className="font-bold whitespace-nowrap">{s.name}</span>
                          <span className="ml-1 block text-xs text-muted sm:inline">
                            {s.role === "介護職員" ? s.employment : s.role}
                            {!r.isPeer && s.role === "介護職員" && `（${s.employment === "非常勤" ? "非常勤" : "夜勤なし"}のため平均と比べない）`}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <Bar value={r.nights} max={maxNights} unit="回" gap={r.isPeer ? gapOf(r.nights, summary.nightAvg) : null} />
                        </td>
                        <td className="px-3 py-2">
                          <Bar value={r.weekends} max={maxWeekends} unit="日" gap={r.isPeer ? gapOf(r.weekends, summary.weekendAvg) : null} />
                        </td>
                        <td className="px-3 py-2 text-right">{r.early}</td>
                        <td className="px-3 py-2 text-right">{r.late}</td>
                        <td className={`px-3 py-2 text-right whitespace-nowrap ${Math.abs(r.workDays - r.targetDays) > 2 * (past.length + 1) ? "text-warn-ink font-bold" : ""}`}>
                          {r.workDays}
                          <span className="text-muted">（{r.targetDays}）</span>
                        </td>
                        <td className={`px-3 py-2 text-right ${r.longestStreak > 5 ? "text-warn-ink font-bold" : ""}`}>{r.longestStreak}日</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">{wishText(r)}</td>
                      </tr>
                    );
                  }),
                ];
              })}
            </tbody>
          </table>
        </ScrollFrame>
        <p className="text-xs text-muted">
          {months > 1 && "回数と勤務日数は期間の合計、最長の連勤は月ごとの一番長いものです。"}
          土日の出勤は、土日に早番・日勤・遅番・夜勤で入った日数です（夜勤明けは数えません）。祝日は数えていません。希望休は、提出済みで勤務表に入力済みの日だけを数えます。
        </p>
      </section>
    </div>
  );
}

function wishText(r: FairnessRow) {
  if (r.wishes === 0) return <span className="text-muted">—</span>;
  const ok = r.wishesGranted === r.wishes;
  return (
    <span className={ok ? "text-ok-ink" : "font-bold text-ng-ink"}>
      {r.wishesGranted}/{r.wishes}日
    </span>
  );
}

function Bar({ value, max, unit, gap }: { value: number; max: number; unit: string; gap: "high" | "low" | null }) {
  const color = gap === "high" ? "bg-ng-ink" : gap === "low" ? "bg-off-ink" : "bg-accent";
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 shrink-0 rounded-full bg-background" aria-hidden>
        <div className={`h-2 rounded-full ${color}`} style={{ width: `${(value / max) * 100}%` }} />
      </div>
      <span className="w-12 text-right whitespace-nowrap tabular-nums">
        {value}
        {unit}
      </span>
      {gap && (
        <span className={`rounded px-1 text-xs whitespace-nowrap ${gap === "high" ? "bg-ng text-ng-ink" : "bg-off text-off-ink"}`}>{gap === "high" ? "多い" : "少ない"}</span>
      )}
    </div>
  );
}

function Stat({ label, value, note, warn }: { label: string; value: string; note: string; warn: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className={`text-2xl font-bold ${warn ? "text-warn-ink" : "text-ok-ink"}`}>{value}</div>
      <div className="text-xs text-muted">{note}</div>
    </div>
  );
}

/** ページから呼ぶ入り口 */
export function FairnessScreen() {
  return <AdminGate>{(ctx) => <FairnessView ctx={ctx} />}</AdminGate>;
}
