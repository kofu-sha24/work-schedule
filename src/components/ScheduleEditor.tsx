"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import DemoPanel, { demoPrimaryButtonClass } from "@/components/DemoPanel";
import AdminGate, { type AdminContext } from "@/components/AdminGate";
import { requestLabels } from "@/components/request-labels";
import ScrollFrame from "@/components/ScrollFrame";
import { groupName, groupOrderOf } from "@/lib/demo-data";
import { formatDateTime, weekdayLabel, weekdayOf, type Period } from "@/lib/period";
import { checkSchedule, countShift, coverageBySlot, defaultSettings, fullTimeEquivalent, workDays, type Issue } from "@/lib/rules";
import { buildSampleSchedule, demoRotationOffsets } from "@/lib/sample-schedule";
import { computeCarry } from "@/lib/fairness";
import { loadFairnessWindow } from "@/lib/fairness-window";
import { loadDraft, loadPastSchedules, loadSchedule, publishSchedule, saveDaysOff, saveSchedule, storeDraft } from "@/lib/schedule-store";
import { DAYS_OFF_RANGE, defaultDaysOff, japaneseHolidays, monthlyTarget, withMonthlyTargets } from "@/lib/calendar";
import { shiftOrder, shiftTypes, type ScheduleCells, type ShiftCode } from "@/lib/shifts";
import { errorMessage } from "@/lib/remote";
import { requestAutoSchedule, type SolveResult } from "@/lib/solve-client";
import { loadCareModel } from "@/lib/care-demand";
import Link from "next/link";

type Tool = ShiftCode | "clear" | "lock";
type Locks = Record<string, Record<number, true>>;

const LOCK_KEY_PREFIX = "work-schedule:locks:";

/** 固定したマスはこのブラウザに覚えておく（勤務表そのものとは別） */
function loadLocks(period: string): Locks {
  try {
    const raw = window.localStorage.getItem(LOCK_KEY_PREFIX + period);
    return raw ? (JSON.parse(raw) as Locks) : {};
  } catch {
    return {};
  }
}

function storeLocks(period: string, locks: Locks) {
  try {
    window.localStorage.setItem(LOCK_KEY_PREFIX + period, JSON.stringify(locks));
  } catch {
    // 保存できなくても画面はそのまま使える
  }
}

/**
 * 勤務表の画面。
 * 上のパレットで勤務を選び、マスを押して入れていく。
 * 入れるたびにルールをチェックし、違反のあるマスを赤（必ず守る）・黄（なるべく守る）で示す。
 * 「自動で作る」を押すと、固定したマスを残して残りを自動作成（api/solve.py）で埋める。
 */
export default function ScheduleEditor({ ctx }: { ctx: AdminContext }) {
  const { period, units, requests, mode, pairs } = ctx;
  const settings = useMemo(() => defaultSettings(units), [units]);
  const [cells, setCells] = useState<ScheduleCells>({});
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("day");
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [locks, setLocksState] = useState<Locks>({});
  const [solving, setSolving] = useState(false);
  const [solveResult, setSolveResult] = useState<SolveResult | null>(null);
  const [undo, setUndo] = useState<ScheduleCells | null>(null);
  const [savedCells, setSavedCells] = useState<ScheduleCells>({});
  const [published, setPublished] = useState<{ cells: ScheduleCells; at: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  /** その月の公休数（null＝土日祝の数） */
  const [daysOff, setDaysOff] = useState<number | null>(null);
  // 勤務日数の目安は月ごとに計算する（常勤＝月の日数−公休数、非常勤＝週の日数から）
  const staff = useMemo(() => withMonthlyTargets(ctx.staff, period, daysOff), [ctx.staff, period, daysOff]);

  function setLocks(next: Locks) {
    setLocksState(next);
    storeLocks(period.key, next);
  }

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    loadSchedule(period.key)
      .then((s) => {
        if (cancelled) return;
        setLocksState(loadLocks(period.key));
        setSavedAt(s.updatedAt);
        setSavedCells(s.cells);
        setDaysOff(s.daysOff);
        setPublished(s.publishedAt && s.publishedCells ? { cells: s.publishedCells, at: s.publishedAt } : null);
        // 保存していない下書きがあれば、そちらを開く
        const draft = loadDraft(period.key);
        if (draft) {
          setCells(draft);
          setDirty(true);
          setMessage("保存していない変更を開きました。");
        } else {
          setCells(s.cells);
          setDirty(false);
        }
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
    () => checkSchedule({ cells, staff, units, requests, period, settings, pairs }),
    [cells, staff, units, requests, period, settings, pairs],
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
      groupOrderOf(units)
        .map((g) => ({ id: g, name: groupName(g, units), members: staff.filter((s) => s.unitId === g) }))
        .filter((g) => g.members.length > 0),
    [staff, units],
  );

  const fte = fullTimeEquivalent(cells, staff, period, settings);
  const filledCount = staff.reduce((sum, s) => sum + Object.keys(cells[s.id] ?? {}).length, 0);
  const totalCells = staff.length * period.daysInMonth;

  function update(next: ScheduleCells) {
    setCells(next);
    setDirty(true);
    setMessage(null);
    storeDraft(period.key, next);
  }

  function discardDraft() {
    if (!window.confirm("保存していない変更を捨てて、最後に保存した勤務表に戻します。よろしいですか？")) return;
    storeDraft(period.key, null);
    setCells(savedCells);
    setDirty(false);
    setUndo(null);
    setSolveResult(null);
    setMessage("最後に保存した勤務表に戻しました。");
  }

  function applyTool(staffId: string, day: number) {
    const row = { ...(cells[staffId] ?? {}) };
    const lockRow = { ...(locks[staffId] ?? {}) };
    if (tool === "lock") {
      // 固定の切り替え。空いたマスは固定できない
      if (lockRow[day]) delete lockRow[day];
      else if (row[day]) lockRow[day] = true;
      setLocks({ ...locks, [staffId]: lockRow });
      return;
    }
    if (tool === "clear") {
      delete row[day];
      delete lockRow[day];
    } else {
      // 手で入れたマスは、自動作成で書き換えないように固定する
      row[day] = tool;
      lockRow[day] = true;
      // 夜勤を入れたら、翌日が空いていれば「明」を入れる
      if (tool === "night" && day < period.daysInMonth && !row[day + 1]) {
        row[day + 1] = "after";
        lockRow[day + 1] = true;
      }
    }
    setLocks({ ...locks, [staffId]: lockRow });
    update({ ...cells, [staffId]: row });
  }

  const lockedCount = Object.values(locks).reduce((sum, row) => sum + Object.keys(row).length, 0);

  async function autoSchedule() {
    const fixed: ScheduleCells = {};
    Object.entries(locks).forEach(([id, row]) => {
      Object.keys(row).forEach((d) => {
        const code = cells[id]?.[Number(d)];
        if (code) fixed[id] = { ...(fixed[id] ?? {}), [Number(d)]: code };
      });
    });
    setSolving(true);
    setSolveResult(null);
    // 公平性の画面で選んだ月数のうち、前の月までの夜勤・土日の偏りを持ち越す
    let carry = {};
    try {
      carry = computeCarry(await loadPastSchedules(period, loadFairnessWindow() - 1), staff);
    } catch {
      // 前の月が読めなくても、今月だけで組む
    }
    // 「手薄な時間帯」の画面で決めた必要人数も渡し、下回る時間帯が減るように組ませる
    const result = await requestAutoSchedule({ period, staff, units, requests, fixed, settings, careModel: loadCareModel(units), carry, pairs });
    setSolving(false);
    setSolveResult(result);
    if (result.status === "ok") {
      setUndo(cells);
      update(result.cells);
    }
  }

  function undoAuto() {
    if (!undo) return;
    update(undo);
    setUndo(null);
    setSolveResult(null);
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
    setLocks({});
    setSolveResult(null);
  }

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const at = await saveSchedule(period.key, cells);
      setSavedAt(at);
      setSavedCells(cells);
      setDirty(false);
      storeDraft(period.key, null);
      setMessage("保存しました。");
    } catch (e) {
      setMessage(`保存できませんでした: ${errorMessage(e)}`);
    } finally {
      setSaving(false);
    }
  }

  const publishedChanged = published !== null && JSON.stringify(sortCells(published.cells)) !== JSON.stringify(sortCells(cells));

  async function publish() {
    const unfilled = totalCells - filledCount;
    const notes = [
      errors.length > 0 ? `必ず直すことが${errors.length}件残っています。` : "",
      unfilled > 0 ? `まだ入っていないマスが${unfilled}あります。` : "",
    ].filter(Boolean);
    const ask = `${notes.join("")}${notes.length ? "\n" : ""}この勤務表を確定して、職員が専用URLで見られるようにします。よろしいですか？`;
    if (!window.confirm(ask)) return;
    setPublishing(true);
    setMessage(null);
    try {
      const at = await publishSchedule(period.key, cells);
      setSavedAt(at);
      setSavedCells(cells);
      setPublished({ cells, at });
      setDirty(false);
      storeDraft(period.key, null);
      setMessage("確定して、職員に公開しました。");
    } catch (e) {
      setMessage(`公開できませんでした: ${errorMessage(e)}`);
    } finally {
      setPublishing(false);
    }
  }

  if (status === "loading") return <p className="text-sm text-muted">勤務表を読み込んでいます…</p>;
  if (status === "error") return <p className="rounded-lg bg-ng px-3 py-2 text-sm text-ng-ink">{message}</p>;

  return (
    <div className="space-y-6">
      {mode.kind === "demo" && (
        <DemoPanel note="「サンプルの勤務表を入れる」で、ルール違反が残った状態の勤務表を試せます。「自動で作る」（下の道具の欄）を押すと、違反のない勤務表に組み直します。">
          <button
            type="button"
            onClick={() => {
              update(buildSampleSchedule(staff, period, demoRotationOffsets));
              setLocks({});
            }}
            className={demoPrimaryButtonClass}
          >
            サンプルの勤務表を入れる
          </button>
        </DemoPanel>
      )}
      <div className="space-y-1">
        <h1 className="text-xl font-bold">
          {period.year}年{period.month}月の勤務表
        </h1>
        <p className="text-sm text-muted">
          勤務を選んでマスを押すと入ります。夜勤を入れると翌日に「明」が自動で入ります。
          手で入れたマスは固定され、「自動で作る」を押しても書き換わりません。
          「空ける」はマスを未入力に戻して固定も外すボタンで、そのマスは「自動で作る」で埋め直されます（休みに決めたい日は「休」を入れます）。
        </p>
      </div>

      <DaysOffPanel period={period} daysOff={daysOff} onChange={setDaysOff} />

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

      <section className="z-40 space-y-3 rounded-xl border border-line bg-surface p-3 shadow-sm sm:sticky sm:top-0">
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
            title="押したマスを空にして、固定も外す（「自動で作る」で埋め直される）。休みにしたいときは「休」を使う"
            className={`rounded-lg border-2 bg-background px-2 py-1 text-sm font-bold text-muted ${
              tool === "clear" ? "border-accent" : "border-line"
            }`}
          >
            空ける<span className="hidden text-xs font-normal sm:inline">（自動に任せる）</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={tool === "lock"}
            onClick={() => setTool("lock")}
            title="押したマスの固定を付けたり外したりする"
            className={`rounded-lg border-2 bg-background px-2 py-1 text-sm font-bold text-accent ${
              tool === "lock" ? "border-accent" : "border-line"
            }`}
          >
            固定
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={autoSchedule}
            disabled={solving}
            className="rounded-lg border-2 border-accent px-4 py-2 text-sm font-bold text-accent disabled:opacity-50"
          >
            {solving ? "作成中…（10秒ほどかかります）" : "自動で作る"}
          </button>
          <span className="text-xs text-muted">固定 {lockedCount}マス</span>
          {lockedCount > 0 && (
            <button type="button" onClick={() => setLocks({})} className="text-xs text-accent underline">
              固定をすべて外す
            </button>
          )}
          {undo && (
            <button type="button" onClick={undoAuto} className="text-xs text-accent underline">
              自動作成の前に戻す
            </button>
          )}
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
          <button
            type="button"
            onClick={publish}
            disabled={publishing || filledCount === 0 || (published !== null && !publishedChanged)}
            className="rounded-lg border-2 border-accent bg-surface px-4 py-2 text-sm font-bold text-accent disabled:opacity-50"
          >
            {publishing ? "公開中…" : published && !publishedChanged ? "公開済み" : "確定して職員に公開"}
          </button>
          <button type="button" onClick={fillRestWithOff} className="rounded-lg border border-line px-3 py-2 text-sm">
            空いたマスを休みにする
          </button>
          <button type="button" onClick={clearAll} className="rounded-lg border border-line px-3 py-2 text-sm text-ng-ink">
            すべて消す
          </button>
          <span className="text-xs text-muted" aria-live="polite">
            {message ?? (savedAt ? `最終保存 ${formatDateTime(savedAt)}` : "まだ保存していません")}
          </span>
          {dirty && (
            <>
              <span className="text-xs text-warn-ink">保存していない変更があります（このブラウザには残ります）</span>
              <button type="button" onClick={discardDraft} className="text-xs text-accent underline">
                変更を捨てる
              </button>
            </>
          )}
        </div>
      </section>

      <PublishStatus published={published} changed={publishedChanged} mode={mode.kind} />

      {solveResult && <SolveResultPanel result={solveResult} period={period} onClose={() => setSolveResult(null)} />}

      <section className="space-y-2">
        <Legend />
        <ScrollFrame label="勤務表">
          <table className="border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="sticky top-0 left-0 z-30 min-w-36 border-b border-line bg-surface px-2 py-1 text-left">職員</th>
                {days.map((d) => {
                  const w = weekdayOf(period, d);
                  const bad = dayIssues.get(d);
                  return (
                    <th
                      key={d}
                      title={bad?.map((i) => i.message).join("\n")}
                      className={`sticky top-0 z-20 w-8 min-w-8 border-b border-l border-line px-0 py-1 font-normal ${
                        bad ? "bg-ng text-ng-ink" : w === 0 ? "bg-surface text-ng-ink" : w === 6 ? "bg-surface text-accent" : "bg-surface"
                      }`}
                    >
                      <div className="font-bold">{d}</div>
                      <div>{weekdayLabel(w)}</div>
                    </th>
                  );
                })}
                <th className="sticky top-0 z-20 border-b border-l border-line bg-surface px-2 py-1 whitespace-nowrap">勤務日数</th>
                <th className="sticky top-0 z-20 border-b border-l border-line bg-surface px-2 py-1">夜勤</th>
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
                              {(s.position || s.isUnitLeader) && <span className="ml-1 rounded bg-off px-1 text-off-ink">{s.position || "リーダー"}</span>}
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
                              locked={Boolean(locks[s.id]?.[d])}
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
        </ScrollFrame>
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
  locked,
  label,
  onClick,
}: {
  code: ShiftCode | undefined;
  wish: keyof typeof requestLabels | undefined;
  issues: Issue[] | undefined;
  locked: boolean;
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
    locked ? "固定" : null,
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
        {locked && <span className="absolute bottom-0.5 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded bg-accent" aria-hidden />}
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

function SolveResultPanel({ result, period, onClose }: { result: SolveResult; period: { month: number }; onClose: () => void }) {
  const close = (
    <button type="button" onClick={onClose} className="text-xs text-muted underline">
      閉じる
    </button>
  );
  if (result.status === "ok") {
    return (
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-ok p-4 text-sm text-ok-ink" aria-live="polite">
        <p>
          <span className="font-bold">自動で作りました（{result.seconds}秒）。</span>
          必ず守るルールはすべて満たしています。守れなかった「なるべく」のルールは、下のチェック結果に出ます。
          介助の量に対して人が足りない時間は、保存してから
          <Link href="/admin/heatmap" className="underline">
            手薄な時間帯
          </Link>
          で確認できます。
        </p>
        {close}
      </section>
    );
  }
  if (result.status === "infeasible") {
    return (
      <section className="space-y-2 rounded-xl border border-ng-ink bg-ng p-4 text-sm text-ng-ink" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">この条件では勤務表を組めません</h2>
          {close}
        </div>
        {result.conflicts.length > 0 ? (
          <>
            <p>
              {result.conflicts.length === 1
                ? "次の条件が、必ず守るルール（夜勤に入れない職員は夜勤なし、夜勤の翌日は明、など）と合いません。"
                : "次の条件がぶつかっていて、同時には満たせません。"}
            </p>
            <ul className="list-disc space-y-0.5 pl-5">
              {result.conflicts.map((c, i) => (
                <li key={i}>
                  <span className="font-bold">{c.day ? `${period.month}月${c.day}日` : `${period.month}月全体`}</span>{" "}
                  {c.message}
                </li>
              ))}
            </ul>
            <p>
              どれか1つをゆるめると組める可能性があります。たとえば、勤務不可の日を本人と相談する、固定したマスを外す、ほかのユニットや遊軍から応援を入れる、勤務日数の目安を見直す、などです。
            </p>
          </>
        ) : (
          <p>ぶつかっている条件を時間内に絞り込めませんでした。固定したマスを減らして、もう一度試してください。</p>
        )}
      </section>
    );
  }
  return (
    <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-warn p-4 text-sm text-warn-ink" aria-live="polite">
      <p>
        {result.status === "timeout"
          ? "時間内に勤務表を作れませんでした。固定したマスを減らすか、もう一度試してください。"
          : `自動作成でエラーが起きました: ${result.message}`}
      </p>
      {close}
    </section>
  );
}

function PublishStatus({ published, changed, mode }: { published: { at: string } | null; changed: boolean; mode: "demo" | "remote" }) {
  const where = mode === "demo" ? "職員の希望の画面（名前を選んだ先）" : "職員それぞれの専用URL";
  if (!published) {
    return (
      <p className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-muted">
        職員への公開: <span className="font-bold">まだです。</span>勤務表ができたら「確定して職員に公開」を押すと、{where}で自分の勤務が見られるようになります。
      </p>
    );
  }
  if (changed) {
    return (
      <p className="rounded-lg bg-warn px-3 py-2 text-sm text-warn-ink">
        職員への公開: {formatDateTime(published.at)} に公開した後に変更があります。職員にはまだ前の内容が見えています。変更を知らせるときは、もう一度「確定して職員に公開」を押してください。
      </p>
    );
  }
  return (
    <p className="rounded-lg bg-ok px-3 py-2 text-sm text-ok-ink">
      職員への公開: {formatDateTime(published.at)} に確定して公開しました。{where}で、自分の勤務が見られます。
    </p>
  );
}

function sortCells(cells: ScheduleCells) {
  return Object.keys(cells)
    .sort()
    .map((id) => [id, Object.entries(cells[id]).sort(([a], [b]) => Number(a) - Number(b))]);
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
      <span className="flex items-center gap-1">
        <span className="inline-block h-0.5 w-3 rounded bg-accent" /> 固定したマス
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

/**
 * その月の公休数。常勤の勤務日数の目安（月の日数 − 公休数）が決まる。
 * 変えるとすぐ保存する（勤務表の保存とは別）。
 */
function DaysOffPanel({ period, daysOff, onChange }: { period: Period; daysOff: number | null; onChange: (n: number | null) => void }) {
  const base = defaultDaysOff(period);
  const holidays = japaneseHolidays(period.year, period.month);
  const value = daysOff ?? base;
  const [text, setText] = useState(String(value));
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => setText(String(value)), [value]);

  async function commit(next: number | null) {
    const prev = daysOff;
    onChange(next);
    try {
      await saveDaysOff(period.key, next);
      setNote("保存しました");
    } catch (e) {
      onChange(prev);
      setNote(`保存できませんでした: ${errorMessage(e)}`);
    }
  }

  function submit() {
    const n = Number(text);
    if (text.trim() === "" || !Number.isInteger(n) || n < DAYS_OFF_RANGE[0] || n > DAYS_OFF_RANGE[1]) {
      setNote(`公休数は${DAYS_OFF_RANGE[0]}〜${DAYS_OFF_RANGE[1]}日で入れてください`);
      setText(String(value));
      return;
    }
    if (n === value) return;
    void commit(n === base ? null : n);
  }

  const partTimeExample = monthlyTarget({ employment: "非常勤", weeklyDays: 3 }, period, daysOff);
  return (
    <section aria-label="今月の公休数" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-surface p-3 text-sm">
      <label className="flex items-center gap-2 font-bold">
        今月の公休
        <input
          type="number"
          inputMode="numeric"
          min={DAYS_OFF_RANGE[0]}
          max={DAYS_OFF_RANGE[1]}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={submit}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          className="w-16 rounded-lg border border-line bg-white px-2 py-1 text-right"
        />
        日
      </label>
      <span>
        常勤の勤務日数の目安 <strong>{period.daysInMonth - value}日</strong>
        <span className="text-muted">（{period.daysInMonth}日 − {value}日）</span>
      </span>
      <span className="text-muted">非常勤は週の勤務日数から（週3日なら{partTimeExample}日）</span>
      <span className="w-full text-xs text-muted">
        初めは土日と祝日の数（{base}日{holidays.length > 0 ? `、祝日 ${holidays.map((d) => `${period.month}/${d}`).join("・")}` : ""}）です。
        {daysOff !== null && (
          <button type="button" onClick={() => void commit(null)} className="ml-2 underline">
            土日祝の数（{base}日）に戻す
          </button>
        )}
        {note && <span className="ml-2" role="status">{note}</span>}
      </span>
    </section>
  );
}
