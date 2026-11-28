"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { groupName } from "@/lib/demo-data";
import { formatDate, formatDateTime, weekdayLabel, weekdayOf, type Period } from "@/lib/period";
import { saveRequest, useRequests } from "@/lib/storage";
import { useTargetPeriod } from "@/lib/use-period";
import type { DayRequest, ShiftRequest, Staff } from "@/lib/types";
import { requestLabels } from "./request-labels";

type Tool = DayRequest | "clear";

export default function RequestForm({ staff }: { staff: Staff }) {
  const period = useTargetPeriod();
  const requests = useRequests(period?.key ?? "");
  if (!period) return <p className="text-muted">読み込み中…</p>;
  return <Editor key={period.key} staff={staff} period={period} saved={requests[staff.id]} />;
}

function Editor({ staff, period, saved }: { staff: Staff; period: Period; saved?: ShiftRequest }) {
  const [days, setDays] = useState<Record<number, DayRequest>>(saved?.days ?? {});
  const [comment, setComment] = useState(saved?.comment ?? "");
  const [tool, setTool] = useState<Tool>("off");
  const [justSubmitted, setJustSubmitted] = useState(false);

  const tools: DayRequest[] = staff.canNightShift ? ["off", "unavailable", "noNight"] : ["off", "unavailable"];
  const leadingBlanks = weekdayOf(period, 1);
  const pastDeadline = new Date() > endOfDay(period.deadline);

  const counts = useMemo(() => {
    const c: Record<DayRequest, number> = { off: 0, unavailable: 0, noNight: 0 };
    Object.values(days).forEach((v) => (c[v] += 1));
    return c;
  }, [days]);

  const dirty =
    JSON.stringify(sortKeys(days)) !== JSON.stringify(sortKeys(saved?.days ?? {})) ||
    comment !== (saved?.comment ?? "");

  function tapDay(day: number) {
    setJustSubmitted(false);
    setDays((prev) => {
      const next = { ...prev };
      if (tool === "clear" || prev[day] === tool) delete next[day];
      else next[day] = tool;
      return next;
    });
  }

  function submit() {
    saveRequest({
      staffId: staff.id,
      period: period.key,
      days,
      comment: comment.trim(),
      submittedAt: new Date().toISOString(),
    });
    setJustSubmitted(true);
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <Link href="/request" className="text-sm text-accent hover:underline">
          ← 名前の選択に戻る
        </Link>
        <h1 className="text-xl font-bold">
          {period.year}年{period.month}月の希望
        </h1>
        <p className="text-sm text-muted">
          {staff.name}（{groupName(staff.unitId)}・{staff.employment}）
        </p>
        <p className={`text-sm ${pastDeadline ? "text-ng-ink" : "text-muted"}`}>
          締切: {formatDate(period.deadline)}
          {pastDeadline && "（締切を過ぎています。管理者に連絡してください）"}
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-bold">1. 種類を選んで、日付をタップ</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="入力する種類">
          {tools.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={tool === t}
              onClick={() => setTool(t)}
              className={`rounded-full px-4 py-2 text-sm font-bold border-2 ${requestLabels[t].className} ${
                tool === t ? "border-foreground" : "border-transparent"
              }`}
            >
              {requestLabels[t].label}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={tool === "clear"}
            onClick={() => setTool("clear")}
            className={`rounded-full px-4 py-2 text-sm font-bold border-2 bg-surface ${
              tool === "clear" ? "border-foreground" : "border-line"
            }`}
          >
            消す
          </button>
        </div>
        <p className="text-xs text-muted">
          {tool === "clear" ? "タップした日の入力を消します" : requestLabels[tool].help}
        </p>
      </div>

      <div className="rounded-xl border border-line bg-surface p-2 sm:p-4">
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold">
          {[0, 1, 2, 3, 4, 5, 6].map((w) => (
            <div key={w} className={`py-1 ${weekdayColor(w)}`}>
              {weekdayLabel(w)}
            </div>
          ))}
          {Array.from({ length: leadingBlanks }, (_, i) => (
            <div key={`blank-${i}`} />
          ))}
          {Array.from({ length: period.daysInMonth }, (_, i) => {
            const day = i + 1;
            const value = days[day];
            const w = weekdayOf(period, day);
            return (
              <button
                key={day}
                type="button"
                onClick={() => tapDay(day)}
                aria-label={`${period.month}月${day}日${value ? `、${requestLabels[value].label}` : ""}`}
                className={`flex aspect-square flex-col items-center justify-center rounded-lg border text-sm transition-colors ${
                  value ? `${requestLabels[value].className} border-transparent` : "border-line hover:border-accent"
                }`}
              >
                <span className={value ? "" : weekdayColor(w)}>{day}</span>
                <span className="text-[10px] leading-none font-bold h-3">{value ? requestLabels[value].short : ""}</span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-sm text-muted">
        希望休 {counts.off}日・勤務不可 {counts.unavailable}日
        {staff.canNightShift && `・夜勤不可 ${counts.noNight}日`}
      </p>

      <div className="space-y-2">
        <label htmlFor="comment" className="text-sm font-bold">
          2. 伝えたいこと（任意）
        </label>
        <textarea
          id="comment"
          value={comment}
          onChange={(e) => {
            setJustSubmitted(false);
            setComment(e.target.value);
          }}
          rows={3}
          placeholder="例: 月末はできれば連休にしたいです"
          className="w-full rounded-lg border border-line bg-surface p-3 text-sm"
        />
      </div>

      <div className="space-y-2">
        <button
          type="button"
          onClick={submit}
          disabled={!dirty && !!saved?.submittedAt}
          className="w-full rounded-lg bg-accent px-4 py-3 font-bold text-white disabled:opacity-50 sm:w-auto"
        >
          {saved?.submittedAt ? "出し直す" : "提出する"}
        </button>
        {justSubmitted && saved?.submittedAt ? (
          <p className="rounded-lg bg-ok p-3 text-sm text-ok-ink" role="status">
            提出しました（{formatDateTime(saved.submittedAt)}）。締切までは何度でも出し直せます。
          </p>
        ) : saved?.submittedAt ? (
          <p className="text-sm text-muted">
            {formatDateTime(saved.submittedAt)} に提出済み{dirty && "。変更はまだ提出されていません"}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function weekdayColor(w: number) {
  if (w === 0) return "text-ng-ink";
  if (w === 6) return "text-off-ink";
  return "";
}

function endOfDay(d: Date) {
  const e = new Date(d);
  e.setHours(23, 59, 59, 999);
  return e;
}

function sortKeys(obj: Record<number, DayRequest>) {
  return Object.keys(obj)
    .map(Number)
    .sort((a, b) => a - b)
    .map((k) => [k, obj[k]]);
}
