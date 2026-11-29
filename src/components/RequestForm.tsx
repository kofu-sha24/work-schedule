"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { groupName } from "@/lib/demo-data";
import { useDemoFacility } from "@/lib/facility-store";
import { formatDate, formatDateTime, weekdayLabel, weekdayOf, type Period } from "@/lib/period";
import { errorMessage, fetchRequestByToken, fetchStaffByToken, submitByToken, type TokenStaff } from "@/lib/remote";
import { saveRequest, useRequests } from "@/lib/storage";
import { useTargetPeriod } from "@/lib/use-period";
import type { DayRequest, Employment, ShiftRequest, Staff } from "@/lib/types";
import MyShifts from "./MyShifts";
import { requestLabels } from "./request-labels";

type Tool = DayRequest | "clear";

interface EditorStaff {
  name: string;
  /** 所属の表示名（例: ひまわりユニット） */
  groupLabel: string;
  unitId: string;
  employment: Employment;
  canNightShift: boolean;
}

/** デモモード: 名前を選んで入り、ブラウザに保存する */
export default function RequestForm({ staff }: { staff: Staff }) {
  const period = useTargetPeriod();
  const requests = useRequests(period?.key ?? "");
  const facility = useDemoFacility();
  if (!period) return <p className="text-muted">読み込み中…</p>;
  return (
    <div className="space-y-8">
      <MyShifts source={{ kind: "demo", staffId: staff.id }} />
      <RequestEditor
        key={period.key}
        staff={{ ...staff, groupLabel: groupName(staff.unitId, facility.units) }}
        period={period}
        saved={requests[staff.id]}
        backLink={{ href: "/request", label: "← 名前の選択に戻る" }}
        onSubmit={async (days, comment) => {
          const submittedAt = new Date().toISOString();
          saveRequest({ staffId: staff.id, period: period.key, days, comment, submittedAt });
          return submittedAt;
        }}
      />
    </div>
  );
}

type LoadState = { kind: "loading" } | { kind: "notFound" } | { kind: "error"; message: string } | { kind: "ready"; staff: TokenStaff; saved?: ShiftRequest };

/** 本番モード: 職員ごとの専用URLから入り、Supabase に保存する */
export function TokenRequestForm({ token }: { token: string }) {
  const period = useTargetPeriod();
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    if (!period) return;
    let cancelled = false;
    (async () => {
      try {
        const staff = await fetchStaffByToken(token);
        if (!staff) {
          if (!cancelled) setState({ kind: "notFound" });
          return;
        }
        const saved = await fetchRequestByToken(token, staff.id, period.key);
        if (!cancelled) setState({ kind: "ready", staff, saved });
      } catch (e) {
        if (!cancelled) setState({ kind: "error", message: errorMessage(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, period]);

  if (!period || state.kind === "loading") return <p className="text-muted">読み込み中…</p>;
  if (state.kind === "notFound") {
    return (
      <div className="space-y-2 rounded-xl border border-line bg-surface p-5">
        <h1 className="text-lg font-bold">このURLは使えません</h1>
        <p className="text-sm text-muted">URLが途中で切れていないか確認してください。分からない場合は管理者に連絡してください。</p>
      </div>
    );
  }
  if (state.kind === "error") {
    return <p className="rounded-lg bg-ng p-3 text-sm text-ng-ink">{state.message}</p>;
  }
  return (
    <div className="space-y-8">
      <MyShifts source={{ kind: "token", token }} />
      <RequestEditor
        key={period.key}
        staff={{ ...state.staff, groupLabel: state.staff.unitName ? `${state.staff.unitName}ユニット` : groupName(state.staff.unitId, []) }}
        period={period}
        saved={state.saved}
        onSubmit={(days, comment) => submitByToken(token, period.key, days, comment)}
      />
    </div>
  );
}

/** 希望の入力画面。職員の画面と、管理者が代わりに入れる画面で共通に使う */
export function RequestEditor({
  staff,
  period,
  saved,
  backLink,
  asAdmin = false,
  onSubmit,
}: {
  staff: EditorStaff;
  period: Period;
  saved?: ShiftRequest;
  backLink?: { href: string; label: string };
  /** 管理者が代わりに入れるときは true（締切の案内を出さず、文言を変える） */
  asAdmin?: boolean;
  /** 提出して、提出日時（ISO文字列）を返す。失敗したら例外を投げる */
  onSubmit: (days: Record<number, DayRequest>, comment: string) => Promise<string>;
}) {
  const [days, setDays] = useState<Record<number, DayRequest>>(saved?.days ?? {});
  const [comment, setComment] = useState(saved?.comment ?? "");
  const [tool, setTool] = useState<Tool>("off");
  const [submitted, setSubmitted] = useState<{ days: Record<number, DayRequest>; comment: string; at: string } | null>(
    saved?.submittedAt ? { days: saved.days, comment: saved.comment, at: saved.submittedAt } : null,
  );
  const [justSubmitted, setJustSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tools: DayRequest[] = staff.canNightShift ? ["off", "unavailable", "noNight"] : ["off", "unavailable"];
  const leadingBlanks = weekdayOf(period, 1);
  const pastDeadline = new Date() > endOfDay(period.deadline);

  const counts = useMemo(() => {
    const c: Record<DayRequest, number> = { off: 0, unavailable: 0, noNight: 0 };
    Object.values(days).forEach((v) => (c[v] += 1));
    return c;
  }, [days]);

  const dirty = JSON.stringify(sortKeys(days)) !== JSON.stringify(sortKeys(submitted?.days ?? {})) || comment.trim() !== (submitted?.comment ?? "");

  function tapDay(day: number) {
    setJustSubmitted(false);
    setDays((prev) => {
      const next = { ...prev };
      if (tool === "clear" || prev[day] === tool) delete next[day];
      else next[day] = tool;
      return next;
    });
  }

  async function submit() {
    setSending(true);
    setError(null);
    try {
      const trimmed = comment.trim();
      const at = await onSubmit(days, trimmed);
      setSubmitted({ days, comment: trimmed, at });
      setJustSubmitted(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        {backLink && (
          <Link href={backLink.href} className="text-sm text-accent hover:underline">
            {backLink.label}
          </Link>
        )}
        {asAdmin ? (
          <h2 className="text-xl font-bold">
            {staff.name}さんの{period.month}月の希望を代わりに入れる
          </h2>
        ) : (
          <h1 className="text-xl font-bold">
            {period.year}年{period.month}月の希望
          </h1>
        )}
        <p className="text-sm text-muted">
          {staff.name}（{staff.groupLabel}・{staff.employment}）
        </p>
        {asAdmin ? (
          <p className="rounded-lg bg-off px-3 py-2 text-sm text-off-ink">
            電話や口頭で聞いた希望を、管理者が代わりに入れます。「管理者が入力」と記録され、本人が専用URLから出し直すと本人の内容で上書きされます。
          </p>
        ) : (
          <p className={`text-sm ${pastDeadline ? "text-ng-ink" : "text-muted"}`}>
            締切: {formatDate(period.deadline)}
            {pastDeadline && "（締切を過ぎています。管理者に連絡してください）"}
          </p>
        )}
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
            className={`rounded-full px-4 py-2 text-sm font-bold border-2 bg-surface ${tool === "clear" ? "border-foreground" : "border-line"}`}
          >
            消す
          </button>
        </div>
        <p className="text-xs text-muted">{tool === "clear" ? "タップした日の入力を消します" : requestLabels[tool].help}</p>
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
        希望休 {counts.off}日・勤務不可 {counts.unavailable}日{staff.canNightShift && `・夜勤不可 ${counts.noNight}日`}
      </p>

      <div className="space-y-2">
        <label htmlFor={asAdmin ? "admin-comment" : "comment"} className="text-sm font-bold">
          2. 伝えたいこと（任意）
        </label>
        <textarea
          id={asAdmin ? "admin-comment" : "comment"}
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
          disabled={sending || (!dirty && !!submitted)}
          className="w-full rounded-lg bg-accent px-4 py-3 font-bold text-white disabled:opacity-50 sm:w-auto"
        >
          {sending ? "送信中…" : asAdmin ? "この内容で入れる" : submitted ? "出し直す" : "提出する"}
        </button>
        {error && (
          <p className="rounded-lg bg-ng p-3 text-sm text-ng-ink" role="alert">
            提出できませんでした。{error}
          </p>
        )}
        {justSubmitted && submitted ? (
          <p className="rounded-lg bg-ok p-3 text-sm text-ok-ink" role="status">
            {asAdmin ? `入れました（${formatDateTime(submitted.at)}）。` : `提出しました（${formatDateTime(submitted.at)}）。締切までは何度でも出し直せます。`}
          </p>
        ) : submitted ? (
          <p className="text-sm text-muted">
            {formatDateTime(submitted.at)} に提出済み{dirty && "。変更はまだ提出されていません"}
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
