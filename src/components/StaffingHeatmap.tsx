"use client";

import { GuideSection, PageGuide } from "@/components/PageGuide";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import AdminGate, { type AdminContext } from "@/components/AdminGate";
import {
  defaultCareModel,
  heatSlots,
  levelOf,
  loadCareModel,
  requiredStaff,
  staffedCount,
  storeCareModel,
  type CareModel,
  type Level,
} from "@/lib/care-demand";
import { weekdayLabel, weekdayOf } from "@/lib/period";
import { formatMinutes } from "@/lib/rules";
import { errorMessage } from "@/lib/remote";
import { loadDraft, loadSchedule } from "@/lib/schedule-store";
import type { ScheduleCells } from "@/lib/shifts";
import ScrollFrame from "@/components/ScrollFrame";

const levelClass: Record<Level, string> = {
  short: "bg-ng text-ng-ink font-bold",
  tight: "bg-warn text-warn-ink",
  ok: "bg-ok text-ok-ink",
  none: "bg-background text-muted",
};

/** 曜日の並び（月曜始まり） */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/**
 * 手薄な時間帯の画面。
 * 勤務表の配置人数と、介助の量から出した必要人数を30分ごとに比べ、色で示す。
 */
export default function StaffingHeatmap({ ctx }: { ctx: AdminContext }) {
  const { period, staff, units } = ctx;
  const [cells, setCells] = useState<ScheduleCells | null>(null);
  const [fromDraft, setFromDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<string>("all");
  const [view, setView] = useState<"month" | "week">("month");
  const [model, setModelState] = useState<CareModel>(() => defaultCareModel(units));

  useEffect(() => {
    setModelState(loadCareModel(units));
  }, [units]);

  useEffect(() => {
    loadSchedule(period.key)
      .then((s) => {
        // 勤務表の画面で保存前の変更があれば、そちらで表示する
        const draft = loadDraft(period.key);
        setFromDraft(draft !== null);
        setCells(draft ?? s.cells);
      })
      .catch((e) => setError(`勤務表を読み込めませんでした: ${errorMessage(e)}`));
  }, [period.key]);

  function setModel(next: CareModel) {
    setModelState(next);
    storeCareModel(next);
  }

  const slots = useMemo(() => heatSlots(), []);
  const days = useMemo(() => Array.from({ length: period.daysInMonth }, (_, i) => i + 1), [period.daysInMonth]);
  const targetUnits = useMemo(() => (target === "all" ? units : units.filter((u) => u.id === target)), [target, units]);

  /** grid[slot][day] = { staffed, required } */
  const grid = useMemo(() => {
    if (!cells) return null;
    return slots.map((minute) =>
      days.map((day) => {
        const weekday = weekdayOf(period, day);
        const required = Math.round(targetUnits.reduce((sum, u) => sum + requiredStaff(model, u, weekday, minute), 0) * 10) / 10;
        const staffed = staffedCount(cells, staff, day, minute, target === "all" ? undefined : target);
        // 1日の朝（10時まで）は前月の夜勤者がいるはずだが、前月の勤務表を見ていないので数えない
        const unknown = day === 1 && minute < 10 * 60;
        return { staffed, required, unknown };
      }),
    );
  }, [cells, slots, days, period, targetUnits, model, staff, target]);

  const filled = cells ? Object.values(cells).some((row) => Object.keys(row).length > 0) : false;

  if (error) return <p className="rounded-lg bg-ng px-3 py-2 text-sm text-ng-ink">{error}</p>;
  if (!cells || !grid) return <p className="text-sm text-muted">勤務表を読み込んでいます…</p>;

  // まとめ: 足りないコマの数と、一番足りない日が多い時間帯
  let shortCells = 0;
  let worst = { minute: slots[0], count: 0, known: days.length };
  grid.forEach((row, i) => {
    const count = row.filter((c) => !c.unknown && levelOf(c.staffed, c.required) === "short").length;
    shortCells += count;
    if (count > worst.count) worst = { minute: slots[i], count, known: row.filter((c) => !c.unknown).length };
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold">
          {period.year}年{period.month}月の手薄な時間帯
        </h1>
        <p className="text-sm text-muted">
          勤務表の配置人数と、介助の量から出した必要人数を30分ごとに比べます。数字はその時間にいる介護職員の人数です（看護職員は数えません）。
          1日の朝は前月の夜勤者が分からないので「–」にしています。
        </p>
      </div>

      {fromDraft && (
        <p className="rounded-lg bg-warn px-3 py-2 text-sm text-warn-ink">
          勤務表に保存していない変更があるので、変更後の勤務表で表示しています。
          <Link href="/admin/schedule" className="underline">勤務表の画面</Link>で「保存する」を押すと確定します。
        </p>
      )}

      {!filled && (
        <p className="rounded-lg bg-warn px-3 py-2 text-sm text-warn-ink">
          この月の勤務表がまだ保存されていません。<Link href="/admin/schedule" className="underline">勤務表の画面</Link>
          で作って保存すると、ここに反映されます。
        </p>
      )}

      <PageGuide
        items={[
          { id: "heatmap-grid", label: "時間帯ごとの人数", note: "30分ごとに、足りているかを色で見る" },
          { id: "care-model", label: "必要人数の出し方を見る・直す", note: "介助の時間や入浴日を施設に合わせる" },
        ]}
      />

      <section className="grid gap-3 sm:grid-cols-3" aria-label="まとめ">
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="text-sm text-muted">人が足りない時間（30分単位）</div>
          <div className={`text-2xl font-bold ${shortCells > 0 ? "text-ng-ink" : "text-ok-ink"}`}>{shortCells}コマ</div>
          <div className="text-xs text-muted">{days.length}日 × 6時〜22時のうち</div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 sm:col-span-2">
          <div className="text-sm text-muted">いちばん手薄になりやすい時間</div>
          {worst.count > 0 ? (
            <>
              <div className="text-2xl font-bold text-ng-ink">
                {formatMinutes(worst.minute)}〜{formatMinutes(worst.minute + 30)}
              </div>
              <div className="text-xs text-muted">
                {worst.known}日中{worst.count}日で人が足りません。{taskAt(model, worst.minute)}
              </div>
            </>
          ) : (
            <div className="text-2xl font-bold text-ok-ink">なし</div>
          )}
        </div>
      </section>

      <GuideSection id="heatmap-grid" number={1} title="時間帯ごとの人数（足りているか）">
        <div className="flex flex-wrap items-center gap-2">
          <Toggle
            label="表示する範囲"
            value={target}
            onChange={setTarget}
            options={[{ value: "all", label: "施設全体" }, ...units.map((u) => ({ value: u.id, label: u.name }))]}
          />
          <Toggle
            label="見方"
            value={view}
            onChange={(v) => setView(v as "month" | "week")}
            options={[
              { value: "month", label: "日付ごと" },
              { value: "week", label: "曜日ごとの平均" },
            ]}
          />
        </div>
        <Legend />
        {view === "month" ? (
          <MonthGrid grid={grid} slots={slots} days={days} weekdayOfDay={(d) => weekdayOf(period, d)} />
        ) : (
          <WeekGrid grid={grid} slots={slots} days={days} weekdayOfDay={(d) => weekdayOf(period, d)} />
        )}
        <p className="text-xs text-muted">
          {target === "all"
            ? "施設全体では、遊軍も含めた介護職員の人数と、全ユニットの必要人数の合計を比べます。夜勤者は2ユニットを受け持つので、朝晩は施設全体で見るのが実態に近くなります。"
            : "ユニットの表では、そのユニットの介護職員だけを数えます。夜勤者は自分のユニットだけに数えるので、朝晩は実際より少なく見えることがあります。"}
        </p>
      </GuideSection>

      <CareModelEditor model={model} units={units} onChange={setModel} onReset={() => {
        storeCareModel(null);
        setModelState(defaultCareModel(units));
      }} />
    </div>
  );
}

type Grid = { staffed: number; required: number; unknown: boolean }[][];

function MonthGrid({ grid, slots, days, weekdayOfDay }: { grid: Grid; slots: number[]; days: number[]; weekdayOfDay: (d: number) => number }) {
  return (
    <ScrollFrame label="日付ごとの手薄な時間帯">
      <table className="border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-30 border-b border-line bg-surface px-2 py-1 text-left">時間</th>
            {days.map((d) => {
              const w = weekdayOfDay(d);
              return (
                <th key={d} className={`sticky top-0 z-20 w-8 min-w-8 border-b border-l border-line bg-surface py-1 font-normal ${w === 0 ? "text-ng-ink" : w === 6 ? "text-accent" : ""}`}>
                  <div className="font-bold">{d}</div>
                  <div>{weekdayLabel(w)}</div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {slots.map((minute, i) => (
            <tr key={minute}>
              <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-2 text-left font-normal whitespace-nowrap">
                {formatMinutes(minute)}
              </th>
              {grid[i].map((c, j) => {
                if (c.unknown) {
                  return (
                    <td
                      key={j}
                      title="前月の夜勤者が分からないので数えていません"
                      className="h-6 border-b border-l border-line bg-background text-center text-muted"
                    >
                      –
                    </td>
                  );
                }
                const level = levelOf(c.staffed, c.required);
                return (
                  <td
                    key={j}
                    title={`${days[j]}日 ${formatMinutes(minute)}〜${formatMinutes(minute + 30)}\n配置 ${c.staffed}人 / 必要 ${c.required}人`}
                    className={`h-6 border-b border-l border-line text-center ${levelClass[level]}`}
                  >
                    {c.staffed}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollFrame>
  );
}

function WeekGrid({ grid, slots, days, weekdayOfDay }: { grid: Grid; slots: number[]; days: number[]; weekdayOfDay: (d: number) => number }) {
  return (
    <ScrollFrame label="曜日ごとの手薄な時間帯" step={160}>
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead>
          <tr>
            <th className="sticky top-0 left-0 z-30 border-b border-line bg-surface px-2 py-1 text-left">時間</th>
            {WEEK_ORDER.map((w) => (
              <th key={w} className={`sticky top-0 z-20 border-b border-l border-line bg-surface px-2 py-1 ${w === 0 ? "text-ng-ink" : w === 6 ? "text-accent" : ""}`}>
                {weekdayLabel(w)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slots.map((minute, i) => (
            <tr key={minute}>
              <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-2 text-left font-normal whitespace-nowrap">
                {formatMinutes(minute)}
              </th>
              {WEEK_ORDER.map((w) => {
                const cols = days.map((d, j) => ({ d, j })).filter(({ d }) => weekdayOfDay(d) === w);
                const items = cols.map(({ j }) => grid[i][j]).filter((c) => !c.unknown);
                const avgStaffed = items.reduce((s, c) => s + c.staffed, 0) / Math.max(1, items.length);
                const avgRequired = items.reduce((s, c) => s + c.required, 0) / Math.max(1, items.length);
                const shortDays = items.filter((c) => levelOf(c.staffed, c.required) === "short").length;
                const level = levelOf(avgStaffed, avgRequired);
                return (
                  <td
                    key={w}
                    title={`${weekdayLabel(w)}曜 ${formatMinutes(minute)}〜${formatMinutes(minute + 30)}\n平均の配置 ${avgStaffed.toFixed(1)}人 / 必要 ${avgRequired.toFixed(1)}人\n足りない日 ${shortDays} / ${items.length}日`}
                    className={`h-6 border-b border-l border-line px-1 text-center whitespace-nowrap ${levelClass[level]}`}
                  >
                    {avgStaffed.toFixed(1)}
                    <span className="opacity-70"> / {avgRequired.toFixed(1)}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-2 py-1 text-xs text-muted">「平均の配置人数 / 必要人数」です。</p>
    </ScrollFrame>
  );
}

function taskAt(model: CareModel, minute: number) {
  const names = model.tasks.filter((t) => t.start < minute + 30 && minute < t.end).map((t) => t.label.replace(/（.*）/, ""));
  return names.length > 0 ? `この時間は${names.join("・")}があります。` : "";
}

function Toggle({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-lg border px-3 py-1 text-sm ${value === o.value ? "border-accent bg-accent text-white" : "border-line bg-surface"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Legend() {
  const items: [Level, string][] = [
    ["short", "足りない"],
    ["tight", "ぎりぎり（余裕0.5人未満）"],
    ["ok", "余裕あり"],
    ["none", "介助なし"],
  ];
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {items.map(([level, text]) => (
        <span key={level} className="flex items-center gap-1">
          <span className={`inline-block h-3 w-3 rounded ${levelClass[level]}`} /> {text}
        </span>
      ))}
    </div>
  );
}

function toTime(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function fromTime(value: string) {
  const [hh, mm] = value.split(":").map(Number);
  return Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : null;
}

function CareModelEditor({
  model,
  units,
  onChange,
  onReset,
}: {
  model: CareModel;
  units: AdminContext["units"];
  onChange: (m: CareModel) => void;
  onReset: () => void;
}) {
  function updateTask(id: string, patch: Partial<CareModel["tasks"][number]>) {
    onChange({ ...model, tasks: model.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  }
  function toggleBathDay(unitId: string, w: number) {
    const current = model.bathDays[unitId] ?? [];
    const next = current.includes(w) ? current.filter((d) => d !== w) : [...current, w].sort();
    onChange({ ...model, bathDays: { ...model.bathDays, [unitId]: next } });
  }

  return (
    <GuideSection id="care-model" number={2} title="必要人数の出し方">
    <p className="text-sm text-muted">介助ごとにかかる時間や入浴日から、時間帯ごとの必要人数を出しています。施設に合わせて数字を直せます。</p>
    <details className="rounded-xl border border-line bg-surface p-4">
      <summary className="inline-flex cursor-pointer rounded-lg border-2 border-accent px-4 py-2 font-bold text-accent">▶ 開いて見る・直す</summary>
      <div className="mt-3 space-y-4 text-sm">
        <p className="text-muted">
          介助ごとに「入所者1人あたり何分かかるか」を決め、時間帯ごとに合計します。それを「30分 × 介助に使える割合」で割ったものが必要人数です。日中（7〜20時）は見守りのため最低1人とします。
          ここの数字はデモ用の仮の値です。施設の実態に合わせて直してください（このブラウザに保存されます）。
        </p>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1 pr-2">介助</th>
                <th className="py-1 pr-2">開始</th>
                <th className="py-1 pr-2">終了</th>
                <th className="py-1 pr-2 whitespace-nowrap">1人あたり（分）</th>
              </tr>
            </thead>
            <tbody>
              {model.tasks.map((t) => (
                <tr key={t.id} className="border-t border-line">
                  <td className="py-1 pr-2">{t.label}</td>
                  <td className="py-1 pr-2">
                    <input
                      type="time"
                      step={1800}
                      value={toTime(t.start)}
                      aria-label={`${t.label}の開始`}
                      onChange={(e) => {
                        const v = fromTime(e.target.value);
                        if (v !== null && v < t.end) updateTask(t.id, { start: v });
                      }}
                      className="rounded border border-line bg-background px-1"
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      type="time"
                      step={1800}
                      value={toTime(t.end)}
                      aria-label={`${t.label}の終了`}
                      onChange={(e) => {
                        const v = fromTime(e.target.value);
                        if (v !== null && v > t.start) updateTask(t.id, { end: v });
                      }}
                      className="rounded border border-line bg-background px-1"
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={t.minutesPerResident}
                      aria-label={`${t.label}の1人あたりの分`}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0 && v <= 120) updateTask(t.id, { minutesPerResident: v });
                      }}
                      className="w-16 rounded border border-line bg-background px-1"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <label className="flex flex-wrap items-center gap-2">
          介助に使える時間の割合
          <input
            type="number"
            min={0.3}
            max={1}
            step={0.1}
            value={model.efficiency}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0.3 && v <= 1) onChange({ ...model, efficiency: v });
            }}
            className="w-16 rounded border border-line bg-background px-1"
          />
          <span className="text-xs text-muted">（記録・申し送り・見守りなどの時間を除いた割合）</span>
        </label>
        <div className="space-y-1">
          <div>入浴の曜日（1人週{model.bathsPerWeek}回）</div>
          {units.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center gap-2">
              <span className="w-20">{u.name}</span>
              {WEEK_ORDER.map((w) => (
                <label key={w} className="flex items-center gap-0.5">
                  <input type="checkbox" checked={(model.bathDays[u.id] ?? []).includes(w)} onChange={() => toggleBathDay(u.id, w)} />
                  {weekdayLabel(w)}
                </label>
              ))}
            </div>
          ))}
        </div>
        <button type="button" onClick={onReset} className="rounded-lg border border-line px-3 py-1 text-sm">
          初期値に戻す
        </button>
      </div>
    </details>
    </GuideSection>
  );
}

/** ページから呼ぶ入り口 */
export function HeatmapScreen() {
  return <AdminGate>{(ctx) => <StaffingHeatmap ctx={ctx} />}</AdminGate>;
}
