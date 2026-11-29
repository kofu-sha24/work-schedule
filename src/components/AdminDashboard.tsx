"use client";

import { useMemo, useRef, useState } from "react";
import { RequestEditor } from "@/components/RequestForm";
import { submitByAdmin } from "@/lib/remote";
import { demoFacility, groupName, groupOrderOf } from "@/lib/demo-data";
import { formatDate, formatDateTime, weekdayLabel, weekdayOf, type Period } from "@/lib/period";
import { buildSampleRequests } from "@/lib/sample-requests";
import { buildPastSampleSchedule, demoRotationOffsets } from "@/lib/sample-schedule";
import { previousPeriods, storePastSchedulesForDemo } from "@/lib/schedule-store";
import { replaceAllRequests, saveRequest } from "@/lib/storage";
import type { ShiftRequest, Staff, Unit } from "@/lib/types";
import AdminGate, { type AdminContext, type AdminMode } from "./AdminGate";

export default function AdminDashboard() {
  return (
    <AdminGate>
      {(ctx) => <DashboardPage ctx={ctx} />}
    </AdminGate>
  );
}

function DashboardPage({ ctx }: { ctx: AdminContext }) {
  const [proxyId, setProxyId] = useState<string>("");
  const proxyRef = useRef<HTMLElement>(null);
  function openProxy(staffId: string) {
    setProxyId(staffId);
    // 入力欄までスクロールする
    setTimeout(() => proxyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }
  return (
    <div className="space-y-6">
      <Dashboard period={ctx.period} staff={ctx.staff} units={ctx.units} requests={ctx.requests} mode={ctx.mode} onProxy={openProxy} />
      <ProxyRequest ctx={ctx} staffId={proxyId} onSelect={setProxyId} sectionRef={proxyRef} />
      {ctx.mode.kind === "demo" && <DemoControls period={ctx.period} staff={ctx.staff} />}
    </div>
  );
}

/**
 * 管理者が職員の代わりに希望を入れる。
 * 電話や口頭で聞いた希望を入れる想定。入れた希望は「管理者が入力」と記録する。
 */
function ProxyRequest({
  ctx,
  staffId,
  onSelect,
  sectionRef,
}: {
  ctx: AdminContext;
  staffId: string;
  onSelect: (id: string) => void;
  sectionRef: React.RefObject<HTMLElement | null>;
}) {
  const { period, staff, units, requests, mode, reload } = ctx;
  const target = staff.find((s) => s.id === staffId);
  return (
    <section ref={sectionRef} className="scroll-mt-4 space-y-3 rounded-xl border border-line bg-surface p-4">
      <h2 className="font-bold">希望を代わりに入れる</h2>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        職員
        <select
          value={staffId}
          onChange={(e) => onSelect(e.target.value)}
          className="rounded-lg border border-line bg-background px-2 py-1.5"
        >
          <option value="">選んでください</option>
          {groupOrderOf(units).map((g) => (
            <optgroup key={g} label={groupName(g, units)}>
              {staff
                .filter((s) => s.unitId === g)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {requests[s.id]?.submittedAt ? "（提出済み）" : "（未提出）"}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {target && (
        <RequestEditor
          key={target.id}
          staff={{ ...target, groupLabel: groupName(target.unitId, units) }}
          period={period}
          saved={requests[target.id]}
          asAdmin
          onSubmit={async (days, comment) => {
            if (mode.kind === "demo") {
              const submittedAt = new Date().toISOString();
              saveRequest({ staffId: target.id, period: period.key, days, comment, submittedAt, enteredBy: "admin" });
              return submittedAt;
            }
            const at = await submitByAdmin(target.id, period.key, days, comment);
            reload();
            return at;
          }}
        />
      )}
    </section>
  );
}

/** 1日に休み希望がこの人数以上集まったら「集中」として目立たせる */
const CROWDED_THRESHOLD = 4;

function Dashboard({
  period,
  staff,
  units,
  requests,
  mode,
  onProxy,
}: {
  period: Period;
  staff: Staff[];
  units: Unit[];
  requests: Record<string, ShiftRequest>;
  mode: AdminMode;
  onProxy: (staffId: string) => void;
}) {
  const urlOf = (id: string) => (mode.kind === "remote" ? `${mode.origin}/r/${mode.tokens[id]}` : "");
  const submitted = staff.filter((s) => requests[s.id]?.submittedAt);
  const missing = staff.filter((s) => !requests[s.id]?.submittedAt);
  const rate = Math.round((submitted.length / staff.length) * 100);
  const daysLeft = Math.ceil((period.deadline.getTime() - startOfToday().getTime()) / 86_400_000);

  const offByDay = useMemo(() => {
    const counts = Array.from({ length: period.daysInMonth + 1 }, () => 0);
    Object.values(requests).forEach((r) => {
      if (!r.submittedAt) return;
      Object.entries(r.days).forEach(([day, kind]) => {
        if (kind === "off" || kind === "unavailable") counts[Number(day)] += 1;
      });
    });
    return counts;
  }, [requests, period.daysInMonth]);
  const maxOff = Math.max(1, ...offByDay);
  const crowdedDays = offByDay
    .map((count, day) => ({ day, count }))
    .filter((d) => d.day > 0 && d.count >= CROWDED_THRESHOLD);

  const reminder =
    mode.kind === "demo"
      ? `【勤務希望の提出のお願い】\n${period.month}月分の勤務希望がまだ届いていない方へ。\n` +
        `${formatDate(period.deadline)}までに、次のURLから提出をお願いします。\n${mode.shareUrl}`
      : `【勤務希望の提出のお願い】\n${period.month}月分の勤務希望がまだ届いていない方へ。\n` +
        `${formatDate(period.deadline)}までに、各自にお送りしている専用URLから提出をお願いします。`;
  const missingUrls = missing.map((s) => `${s.name}\t${urlOf(s.id)}`).join("\n");
  const allUrls = staff.map((s) => `${s.name}\t${urlOf(s.id)}`).join("\n");

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold">
          {period.year}年{period.month}月分の提出状況
        </h1>
        <p className="text-sm text-muted">{demoFacility.name}</p>
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <Stat label="提出済み" value={`${submitted.length} / ${staff.length}人`}>
          <div className="mt-2 h-2 rounded-full bg-background" aria-hidden>
            <div className="h-2 rounded-full bg-accent" style={{ width: `${rate}%` }} />
          </div>
        </Stat>
        <Stat
          label="締切"
          value={formatDate(period.deadline)}
          note={daysLeft > 0 ? `あと${daysLeft}日` : daysLeft === 0 ? "今日まで" : "締切を過ぎています"}
        />
        <Stat
          label="休み希望が集中している日"
          value={`${crowdedDays.length}日`}
          note={`${CROWDED_THRESHOLD}人以上が休み希望`}
        />
      </section>

      {mode.kind === "demo" ? (
        <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
          <h2 className="font-bold">提出用URLを共有する</h2>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              readOnly
              value={mode.shareUrl}
              aria-label="提出用URL"
              className="min-w-0 flex-1 rounded-lg border border-line bg-background px-3 py-2 text-sm"
            />
            <CopyButton text={mode.shareUrl} label="URLをコピー" />
          </div>
        </section>
      ) : (
        <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">職員ごとの専用URL</h2>
            <CopyButton text={allUrls} label="全員分の一覧をコピー" />
          </div>
          <p className="text-sm text-muted">
            一人ずつ違うURLです。本人だけに送ってください。URLを知っている人は、その職員として希望を出せます。
          </p>
        </section>
      )}

      <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">未提出の職員（{missing.length}人）</h2>
          {missing.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <CopyButton text={reminder} label="催促文をコピー" />
              {mode.kind === "remote" && <CopyButton text={missingUrls} label="未提出者のURLをコピー" />}
            </div>
          )}
        </div>
        {missing.length === 0 ? (
          <p className="text-sm text-ok-ink">全員が提出しました。</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {missing.map((s) => (
              <li key={s.id} className="rounded-full bg-ng px-3 py-1 text-sm text-ng-ink">
                {s.name}（{groupName(s.unitId, units)}）
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">催促文は名前を出さない文面なので、全体のグループにそのまま送れます。</p>
      </section>

      <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <h2 className="font-bold">日ごとの休み希望の人数</h2>
        <p className="text-xs text-muted">希望休と勤務不可の合計です。色が濃い日ほど、勤務表を組むのが難しくなります。</p>
        <div className="grid grid-cols-7 gap-1 text-center">
          {[0, 1, 2, 3, 4, 5, 6].map((w) => (
            <div key={w} className="text-xs font-bold text-muted">
              {weekdayLabel(w)}
            </div>
          ))}
          {Array.from({ length: weekdayOf(period, 1) }, (_, i) => (
            <div key={`blank-${i}`} />
          ))}
          {offByDay.slice(1).map((count, i) => {
            const day = i + 1;
            const crowded = count >= CROWDED_THRESHOLD;
            return (
              <div
                key={day}
                className={`rounded-md border py-1 text-xs ${crowded ? "border-ng-ink" : "border-line"}`}
                style={{ background: `color-mix(in srgb, var(--accent) ${Math.round((count / maxOff) * 55)}%, var(--surface))` }}
                title={`${period.month}月${day}日: ${count}人`}
              >
                <div className="text-muted">{day}</div>
                <div className={`font-bold ${crowded ? "text-ng-ink" : ""}`}>{count}</div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-bold">職員ごとの提出内容</h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-background text-left text-xs text-muted">
              <tr>
                <th className="whitespace-nowrap px-3 py-2">所属</th>
                <th className="whitespace-nowrap px-3 py-2">名前</th>
                <th className="whitespace-nowrap px-3 py-2">状態</th>
                <th className="whitespace-nowrap px-3 py-2 text-right">希望休</th>
                <th className="whitespace-nowrap px-3 py-2 text-right">勤務不可</th>
                <th className="whitespace-nowrap px-3 py-2 text-right">夜勤不可</th>
                <th className="whitespace-nowrap px-3 py-2">伝えたいこと</th>
                <th className="whitespace-nowrap px-3 py-2">代わりに入れる</th>
                {mode.kind === "remote" && <th className="whitespace-nowrap px-3 py-2">専用URL</th>}
              </tr>
            </thead>
            <tbody>
              {groupOrderOf(units).flatMap((groupId) =>
                staff
                  .filter((s) => s.unitId === groupId)
                  .map((s) => {
                    const r = requests[s.id];
                    const kinds = Object.values(r?.days ?? {});
                    const done = !!r?.submittedAt;
                    return (
                      <tr key={s.id} className="border-t border-line">
                        <td className="px-3 py-2 text-muted whitespace-nowrap">{groupName(s.unitId, units)}</td>
                        <td className="px-3 py-2 font-bold whitespace-nowrap">
                          {s.name}
                          <span className="ml-1 text-xs font-normal text-muted">
                            {s.unitId === "other" ? `${s.role}・${s.employment}` : s.employment}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {done ? (
                            <span className="text-ok-ink">
                              提出済み {formatDateTime(r!.submittedAt!)}
                              {r!.enteredBy === "admin" && (
                                <span className="ml-1 rounded bg-off px-1 text-xs text-off-ink">管理者が入力</span>
                              )}
                            </span>
                          ) : (
                            <span className="text-ng-ink">未提出</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">{done ? kinds.filter((k) => k === "off").length : "-"}</td>
                        <td className="px-3 py-2 text-right">
                          {done ? kinds.filter((k) => k === "unavailable").length : "-"}
                        </td>
                        <td className="px-3 py-2 text-right">{done ? kinds.filter((k) => k === "noNight").length : "-"}</td>
                        <td className="px-3 py-2 text-muted">{r?.comment}</td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => onProxy(s.id)}
                            className="whitespace-nowrap rounded-lg border border-accent px-2 py-1 text-xs font-bold text-accent"
                          >
                            入れる
                          </button>
                        </td>
                        {mode.kind === "remote" && (
                          <td className="px-3 py-2">
                            <CopyButton text={urlOf(s.id)} label="コピー" small />
                          </td>
                        )}
                      </tr>
                    );
                  }),
              )}
            </tbody>
          </table>
        </div>
      </section>

    </div>
  );
}

function Stat({
  label,
  value,
  note,
  children,
}: {
  label: string;
  value: string;
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
      {note && <p className="text-xs text-muted">{note}</p>}
      {children}
    </div>
  );
}

export function CopyButton({ text, label, small }: { text: string; label: string; small?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className={`rounded-lg border border-accent font-bold text-accent whitespace-nowrap ${
        small ? "px-2 py-1 text-xs" : "px-4 py-2 text-sm"
      }`}
    >
      {copied ? "コピーしました" : label}
    </button>
  );
}

function DemoControls({ period, staff }: { period: Period; staff: Staff[] }) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [pastNote, setPastNote] = useState<string | null>(null);
  return (
    <section className="space-y-2 rounded-xl border border-dashed border-line p-4">
      <h2 className="text-sm font-bold">デモ用の操作</h2>
      <p className="text-xs text-muted">データはこのブラウザの中だけに保存されます。</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            replaceAllRequests(period.key, buildSampleRequests(period, staff));
            setConfirmClear(false);
          }}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white"
        >
          サンプルの提出データを入れる
        </button>
        <button
          type="button"
          onClick={() => {
            const periods = previousPeriods(period, 5);
            storePastSchedulesForDemo(periods.map((p) => ({ period: p, cells: buildPastSampleSchedule(staff, p, demoRotationOffsets) })));
            const first = periods[periods.length - 1];
            setPastNote(`${first.year}年${first.month}月〜${periods[0].month}月の勤務表を入れました。公平性の画面で「直近3か月」「直近6か月」を選ぶと、合計で比べられます。`);
          }}
          className="rounded-lg border border-accent px-4 py-2 text-sm font-bold text-accent"
        >
          前の月のサンプル勤務表を入れる
        </button>
        {confirmClear ? (
          <button
            type="button"
            onClick={() => {
              replaceAllRequests(period.key, {});
              setConfirmClear(false);
            }}
            className="rounded-lg bg-ng px-4 py-2 text-sm font-bold text-ng-ink"
          >
            本当にすべて消す
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="rounded-lg border border-line px-4 py-2 text-sm font-bold"
          >
            提出データをすべて消す
          </button>
        )}
      </div>
      {pastNote && (
        <p className="text-xs text-ok-ink" role="status">
          {pastNote}
        </p>
      )}
    </section>
  );
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
