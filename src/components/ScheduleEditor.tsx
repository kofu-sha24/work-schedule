"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import AdminGate, { type AdminContext } from "@/components/AdminGate";
import { requestLabels } from "@/components/request-labels";
import { groupName, groupOrder } from "@/lib/demo-data";
import { formatDateTime, weekdayLabel, weekdayOf } from "@/lib/period";
import { checkSchedule, countShift, coverageBySlot, defaultSettings, fullTimeEquivalent, workDays, type Issue } from "@/lib/rules";
import { buildSampleSchedule, demoRotationOffsets } from "@/lib/sample-schedule";
import { loadSchedule, saveSchedule } from "@/lib/schedule-store";
import { shiftOrder, shiftTypes, type ScheduleCells, type ShiftCode } from "@/lib/shifts";
import { errorMessage } from "@/lib/remote";

type Tool = ShiftCode | "clear";

/**
 * 勤務表の画面。
 * 上のパレットで勤務を選び、マスを押して入れていく。
 * 入れるたびにルールをチェックし、違反のあるマスを赤（必ず守る）・黄（なるべく守る）で示す。
 */
export default function ScheduleEditor({ ctx }: { ctx: AdminContext }) {
  const { period, staff, units, requests, mode } = ctx;
  const settings = useMemo(() => defaultSettings(units), [units]);
  const [cells, setCells] = useState<ScheduleCells>({});
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("day");
  const [onlyErrors, setOnlyErrors] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    loadSchedule(period.key)
      .then((s) => {
        if (cancelled) return;
        setCells(s.cells);
        setSavedAt(s.updatedAt);
        setDirty(false);
        setStatus("ready");
      })
      .catch((e) => {
        if (cancelled) return;
        setMessage(`勤務表を読み込めませんでした: ${errorMessage(e)}`);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [period.key]);

  // 保存していない変更があるときは、ページを閉じる前に確認する
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const days = useMemo(() => Array.from({ length: period.daysInMonth }, (_, i) => i + 1), [period.daysInMonth]);
  const issues = useMemo(
    () => checkSchedule({ cells, staff, units, requests, period, settings }),
    [cells, staff, units, requests, period, settings],
  );
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  /** マスごとの違反（staffId:day → 一番重いもの） */
  const cellIssues = useMemo(() => {
    const map = new Map<string, Issue[]>();
    issues.forEach((i) => {
      if (!i.staffId || i.day === null) return;
      const key = `${i.staffId}:${i.day}`;
      map.set(key, [...(map.get(key) ?? []), i]);
    });
    return map;
  }, [issues]);

  /** 日ごとの違反（ユニットの空き・夜勤不足） */
  const dayIssues = useMemo(() => {
    const map = new Map<number, Issue[]>();
    issues.forEach((i) => {
      if (i.staffId || i.day === null) return;
      map.set(i.day, [...(map.get(i.day) ?? []), i]);
    });
    return map;
  }, [issues]);

  const groups = useMemo(
    () =>
      groupOrder
        .map((g) => ({ id: g, name: groupName(g), members: staff.filter((s) => s.unitId === g) }))
        .filter((g) => g.members.length > 0),
    [staff],
  );

  const fte = fullTimeEquivalent(cells, staff, period, settings);
  const filledCount = staff.reduce((sum, s) => sum + Object.keys(cells[s.id] ?? {}).length, 0);
  const totalCells = staff.length * period.daysInMonth;

  function update(next: ScheduleCells) {
    setCells(next);
    setDirty(true);
    setMessage(null);
  }

  function applyTool(staffId: string, day: number) {
    const row = { ...(cells[staffId] ?? {}) };
    if (tool === "clear") {
      delete row[day];
    } else {
      row[day] = tool;
      // 夜勤を入れたら、翌日が空いていれば「明」を入れる
      if (tool === "night" && day < period.daysInMonth && !row[day + 1]) row[day + 1] = "after";
    }
    update({ ...cells, [staffId]: row });
  }

  function fillRestWithOff() {
    const next: ScheduleCells = { ...cells };
    staff.forEach((s) => {
      const row = { ...(next[s.id] ?? {}) };
      days.forEach((d) => {
        if (!row[d]) row[d] = "off";
      });
      next[s.id] = row;
    });
    update(next);
  }

  function clearAll() {
    if (!window.confirm("この月の勤務表をすべて消します。よろしいですか？（保存するまでは元に戻せます）")) return;
    update({});
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const at = await saveSchedule(period.key, cells);
      setSavedAt(at);
      setDirty(false);
      setMessage("保存しました。");
    } catch (e) {
      setMessage(`保存できませんでした: ${errorMessage(e)}`);
    } finally {
      setSaving(false);
    }
  }

  if (status === "loading") return <p className="text-sm text-muted">勤務表を読み込んでいます…</p>;
  if (status === "error") return <p className="rounded-lg bg-ng px-3 py-2 text-sm text-ng-ink">{message}</p>;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold">
          {period.year}年{period.month}月の勤務表
        </h1>
        <p className="text-sm text-muted">
          勤務を選んでマスを押すと入ります。夜勤を入れると翌日に「明」が自動で入ります。
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-4" aria-label="チェック結果のまとめ">
        <Stat label="必ず直すこと" value={`${errors.length}件`} tone={errors.length > 0 ? "ng" : "ok"} />
        <Stat label="なるべく直すこと" value={`${warnings.length}件`} tone={warnings.length > 0 ? "warn" : "ok"} />
        <Stat
          label="介護・看護の常勤換算"
          value={`${fte.toFixed(1)}人`}
          note={`基準 ${settings.requiredFte}人以上（入所者3人に1人）`}
          tone={fte >= settings.requiredFte ? "ok" : "ng"}
        />
        <Stat label="入力済みのマス" value={`${Math.round((filledCount / totalCells) * 100)}%`} note={`${filledCount} / ${totalCells}`} />
      </section>

      <section className="sticky top-0 z-20 space-y-3 rounded-xl border border-line bg-surface p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="入れる勤務">
          {shiftOrder.map((code) => (
            <button
              key={code}
              type="button"
              role="radio"
              aria-checked={tool === code}
              onClick={() => setTool(code)}
              title={shiftTypes[code].label}
              className={`flex items-center gap-1 rounded-lg border-2 px-2 py-1 text-sm font-bold ${shiftTypes[code].className} ${
                tool === code ? "border-accent" : "border-transparent"
              }`}
            >
              <span>{shiftTypes[code].symbol}</span>
              <span className="hidden text-xs font-normal sm:inline">{shiftTypes[code].label.replace(/^\S+\s?/, "") || "休み"}</span>
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={tool === "clear"}
            onClick={() => setTool("clear")}
            className={`rounded-lg border-2 bg-background px-2 py-1 text-sm font-bold text-muted ${
              tool === "clear" ? "border-accent" : "border-line"
            }`}
          >
            消す
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={save}
            disabled={saving || !dirty}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            {saving ? "保存中…" : dirty ? "保存する" : "保存済み"}
          </button>
          <button type="button" onClick={fillRestWithOff} className="rounded-lg border border-line px-3 py-2 text-sm">
            空いたマスを休みにする
          </button>
          {mode.kind === "demo" && (
            <button
              type="button"
              onClick={() => update(buildSampleSchedule(staff, period, demoRotationOffsets))}
              className="rounded-lg border border-line px-3 py-2 text-sm"
            >
              サンプルの勤務表を入れる
            </button>
          )}
          <button type="button" onClick={clearAll} className="rounded-lg border border-line px-3 py-2 text-sm text-ng-ink">
            すべて消す
          </button>
          <span className="text-xs text-muted" aria-live="polite">
            {message ?? (savedAt ? `最終保存 ${formatDateTime(savedAt)}` : "まだ保存していません")}
          </span>
        </div>
      </section>

      <section className="space-y-2">
        <Legend />
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="border-collapse text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-36 border-b border-line bg-surface px-2 py-1 text-left">職員</th>
                {days.map((d) => {
                  const w = weekdayOf(period, d);
                  const bad = dayIssues.get(d);
                  return (
                    <th
                      key={d}
                      title={bad?.map((i) => i.message).join("\n")}
                      className={`w-8 min-w-8 border-b border-l border-line px-0 py-1 font-normal ${
                        bad ? "bg-ng text-ng-ink" : w === 0 ? "text-ng-ink" : w === 6 ? "text-accent" : ""
                      }`}
                    >
                      <div className="font-bold">{d}</div>
                      <div>{weekdayLabel(w)}</div>
                    </th>
                  );
                })}
                <th className="border-b border-l border-line px-2 py-1 whitespace-nowrap">勤務日数</th>
                <th className="border-b border-l border-line px-2 py-1">夜勤</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => {
                const unit = units.find((u) => u.id === g.id);
                return (
                  <Fragment key={g.id}>
                    <tr>
                      <th
                        colSpan={days.length + 3}
                        className="sticky left-0 border-b border-line bg-background px-2 py-1 text-left font-bold"
                      >
                        <span className="sticky left-2">{g.name}</span>
                      </th>
                    </tr>
                    {g.members.map((s) => {
                      const dayCount = workDays(cells, s.id, period);
                      const diff = dayCount - s.targetDays;
                      return (
                        <tr key={s.id}>
                          <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-2 py-1 text-left font-normal">
                            <div className="whitespace-nowrap font-bold">
                              {s.name}
                              {s.isUnitLeader && <span className="ml-1 rounded bg-off px-1 text-off-ink">リーダー</span>}
                            </div>
                            <div className="whitespace-nowrap text-muted">
                              {s.role === "介護職員" ? s.qualification : s.role}・{s.employment}
                              {!s.canNightShift && "・夜勤なし"}
                            </div>
                          </th>
                          {days.map((d) => (
                            <Cell
                              key={d}
                              code={cells[s.id]?.[d]}
                              wish={requests[s.id]?.submittedAt ? requests[s.id].days[d] : undefined}
                              issues={cellIssues.get(`${s.id}:${d}`)}
                              label={`${s.name} ${period.month}月${d}日`}
                              onClick={() => applyTool(s.id, d)}
                            />
                          ))}
                          <td
                            className={`border-b border-l border-line px-2 text-center whitespace-nowrap ${
                              Math.abs(diff) > settings.targetDaysTolerance ? "bg-warn text-warn-ink" : ""
                            }`}
                            title={`目安 ${s.targetDays}日`}
                          >
                            {dayCount}
                            <span className="text-muted">/{s.targetDays}</span>
                          </td>
                          <td className="border-b border-l border-line px-2 text-center">{countShift(cells, s.id, period, "night")}</td>
                        </tr>
                      );
                    })}
                    {unit && (
                      <tr>
                        <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-2 py-1 text-left font-normal text-muted">
                          日中の最少人数
                        </th>
                        {days.map((d) => {
                          const min = Math.min(...coverageBySlot(cells, staff, d, settings, unit.id));
                          return (
                            <td
                              key={d}
                              className={`border-b border-l border-line text-center ${min === 0 ? "bg-ng font-bold text-ng-ink" : "text-muted"}`}
                            >
                              {min}
                            </td>
                          );
                        })}
                        <td colSpan={2} className="border-b border-l border-line" />
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              <tr>
                <th scope="row" className="sticky left-0 z-10 bg-surface px-2 py-1 text-left">
                  夜勤の人数
                </th>
                {days.map((d) => {
                  const n = staff.filter((s) => cells[s.id]?.[d] === "night").length;
                  return (
                    <td
                      key={d}
                      className={`border-l border-line text-center font-bold ${n < settings.nightMin ? "bg-ng text-ng-ink" : ""}`}
                    >
                      {n}
                    </td>
                  );
                })}
                <td colSpan={2} className="border-l border-line px-2 text-muted whitespace-nowrap">
                  {settings.nightMin}人以上
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted">
          「日中の最少人数」は、{Math.floor(settings.dayStart / 60)}時〜{Math.floor(settings.dayEnd / 60)}時を
          {settings.slotMinutes}分ごとに区切り、ユニットにいる職員が一番少ない時間帯の人数です。前日の夜勤者も翌朝10時まで数えます。
        </p>
      </section>

      <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">チェック結果</h2>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />
            必ず直すことだけ表示
          </label>
        </div>
        {issues.length === 0 ? (
          <p className="text-sm text-ok-ink">
            {filledCount === 0 ? "まだ勤務が入っていません。" : "ルールに合わない所はありません。"}
          </p>
        ) : (
          <ul className="max-h-96 space-y-1 overflow-y-auto text-sm">
            {[...errors, ...(onlyErrors ? [] : warnings)].map((i, idx) => (
              <li key={idx} className="flex gap-2">
                <span
                  className={`shrink-0 rounded px-1.5 text-xs leading-5 font-bold ${
                    i.severity === "error" ? "bg-ng text-ng-ink" : "bg-warn text-warn-ink"
                  }`}
                >
                  {i.severity === "error" ? "必ず" : "なるべく"}
                </span>
                <span>
                  {i.day !== null && <span className="font-bold">{i.day}日 </span>}
                  {i.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Cell({
  code,
  wish,
  issues,
  label,
  onClick,
}: {
  code: ShiftCode | undefined;
  wish: keyof typeof requestLabels | undefined;
  issues: Issue[] | undefined;
  label: string;
  onClick: () => void;
}) {
  const severity = issues?.some((i) => i.severity === "error") ? "error" : issues ? "warning" : null;
  const ring =
    severity === "error" ? "outline-2 -outline-offset-2 outline-ng-ink" : severity === "warning" ? "outline-2 -outline-offset-2 outline-warn-ink" : "";
  const shift = code ? shiftTypes[code] : null;
  const title = [
    label,
    shift ? shift.label : "未入力",
    wish ? `希望: ${requestLabels[wish].label}` : null,
    ...(issues?.map((i) => i.message) ?? []),
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <td className="border-b border-l border-line p-0">
      <button
        type="button"
        onClick={onClick}
        title={title}
        aria-label={title.replace(/\n/g, "、")}
        className={`relative flex h-9 w-8 items-center justify-center text-sm font-bold ${shift ? shift.className : "bg-surface"} ${ring}`}
      >
        {shift?.symbol ?? ""}
        {wish && (
          <span
            className={`absolute top-0 right-0 rounded-bl px-0.5 text-[9px] leading-3 font-normal ${requestLabels[wish].className}`}
            aria-hidden
          >
            {requestLabels[wish].short}
          </span>
        )}
      </button>
    </td>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "ok" | "ng" | "warn" }) {
  const color = tone === "ng" ? "text-ng-ink" : tone === "warn" ? "text-warn-ink" : tone === "ok" ? "text-ok-ink" : "";
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className={`text-2xl font-bold ${color}`}>{value}</div>
      {note && <div className="text-xs text-muted">{note}</div>}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
      <span className="flex items-center gap-1">
        <span className="inline-block h-3 w-3 outline-2 -outline-offset-2 outline-ng-ink" /> 必ず直す（配置基準・勤務不可など）
      </span>
      <span className="flex items-center gap-1">
        <span className="inline-block h-3 w-3 outline-2 -outline-offset-2 outline-warn-ink" /> なるべく直す（希望休・連勤など）
      </span>
      {(Object.keys(requestLabels) as (keyof typeof requestLabels)[]).map((k) => (
        <span key={k} className="flex items-center gap-1">
          <span className={`rounded px-1 ${requestLabels[k].className}`}>{requestLabels[k].short}</span>
          {requestLabels[k].label}の希望
        </span>
      ))}
    </div>
  );
}

/** 管理者の確認を通ったあとに勤務表を出す（ページから呼ぶ入り口） */
export function ScheduleScreen() {
  return <AdminGate>{(ctx) => <ScheduleEditor ctx={ctx} />}</AdminGate>;
}
