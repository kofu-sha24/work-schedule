"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import AdminGate, { type AdminContext } from "@/components/AdminGate";
import { groupName, groupOrder } from "@/lib/demo-data";
import { computeFairness, gapOf, type FairnessRow } from "@/lib/fairness";
import { errorMessage } from "@/lib/remote";
import { loadDraft, loadSchedule } from "@/lib/schedule-store";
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

  useEffect(() => {
    loadSchedule(period.key)
      .then((s) => {
        const draft = loadDraft(period.key);
        setFromDraft(draft !== null);
        setCells(draft ?? s.cells);
      })
      .catch((e) => setError(`勤務表を読み込めませんでした: ${errorMessage(e)}`));
  }, [period.key]);

  const summary = useMemo(() => (cells ? computeFairness(cells, staff, requests, period) : null), [cells, staff, requests, period]);

  if (error) return <p className="rounded-lg bg-ng px-3 py-2 text-sm text-ng-ink">{error}</p>;
  if (!cells || !summary) return <p className="text-sm text-muted">勤務表を読み込んでいます…</p>;

  const filled = Object.values(cells).some((row) => Object.keys(row).length > 0);
  const byId = new Map(summary.rows.map((r) => [r.staffId, r]));
  const maxNights = Math.max(1, ...summary.rows.map((r) => r.nights));
  const maxWeekends = Math.max(1, ...summary.rows.map((r) => r.weekends));
  const wishRate = summary.wishes > 0 ? Math.round((summary.wishesGranted / summary.wishes) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold">
          {period.year}年{period.month}月の公平性
        </h1>
        <p className="text-sm text-muted">
          負担になりやすい勤務の回数と、希望休が通った割合を職員ごとに比べます。夜勤と土日は、夜勤に入る常勤の介護職員（{summary.peerCount}人）どうしで平均と比べ、
          2回以上多い人を<span className="rounded bg-ng px-1 text-ng-ink">多い</span>、少ない人を<span className="rounded bg-off px-1 text-off-ink">少ない</span>で示します。
        </p>
      </div>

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
        <Stat label="夜勤の回数（夜勤に入る常勤の人）" value={`${summary.nightRange[0]}〜${summary.nightRange[1]}回`} note={`平均 ${summary.nightAvg.toFixed(1)}回・差 ${summary.nightRange[1] - summary.nightRange[0]}回`} warn={summary.nightRange[1] - summary.nightRange[0] >= 2} />
        <Stat label="土日の出勤（夜勤に入る常勤の人）" value={`${summary.weekendRange[0]}〜${summary.weekendRange[1]}日`} note={`平均 ${summary.weekendAvg.toFixed(1)}日・差 ${summary.weekendRange[1] - summary.weekendRange[0]}日`} warn={summary.weekendRange[1] - summary.weekendRange[0] >= 3} />
        <Stat
          label="希望休が通った割合"
          value={wishRate === null ? "—" : `${wishRate}%`}
          note={summary.wishes > 0 ? `${summary.wishes}日のうち${summary.wishesGranted}日` : "提出された希望休はまだありません"}
          warn={wishRate !== null && wishRate < 100}
        />
      </section>

      <section className="space-y-2">
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-background text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2">職員</th>
                <th className="px-3 py-2">夜勤</th>
                <th className="px-3 py-2">土日の出勤</th>
                <th className="px-3 py-2 text-right">早番</th>
                <th className="px-3 py-2 text-right">遅番</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">勤務日数（目安）</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">最長の連勤</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">希望休</th>
              </tr>
            </thead>
            <tbody>
              {groupOrder.map((g) => {
                const members = staff.filter((s) => s.unitId === g);
                if (members.length === 0) return null;
                return [
                  <tr key={`h-${g}`} className="border-t border-line bg-background">
                    <th colSpan={8} className="px-3 py-1 text-left text-xs font-bold">
                      {groupName(g)}
                    </th>
                  </tr>,
                  ...members.map((s) => {
                    const r = byId.get(s.id)!;
                    return (
                      <tr key={s.id} className="border-t border-line">
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="font-bold">{s.name}</span>
                          <span className="ml-1 text-xs text-muted">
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
                        <td className={`px-3 py-2 text-right whitespace-nowrap ${Math.abs(r.workDays - r.targetDays) > 2 ? "text-warn-ink font-bold" : ""}`}>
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
        </div>
        <p className="text-xs text-muted">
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
      <span className="w-10 text-right tabular-nums">
        {value}
        {unit}
      </span>
      {gap && (
        <span className={`rounded px-1 text-xs ${gap === "high" ? "bg-ng text-ng-ink" : "bg-off text-off-ink"}`}>{gap === "high" ? "多い" : "少ない"}</span>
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
