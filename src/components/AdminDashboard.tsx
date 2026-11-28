"use client";

import { useEffect, useMemo, useState } from "react";
import { demoFacility, groupName, groupOrder } from "@/lib/demo-data";
import { formatDate, formatDateTime, weekdayLabel, weekdayOf, type Period } from "@/lib/period";
import { buildSampleRequests } from "@/lib/sample-requests";
import { replaceAllRequests, useRequests } from "@/lib/storage";
import { useTargetPeriod } from "@/lib/use-period";
import type { ShiftRequest } from "@/lib/types";

/** 1日に休み希望がこの人数以上集まったら「集中」として目立たせる */
const CROWDED_THRESHOLD = 4;

export default function AdminDashboard() {
  const period = useTargetPeriod();
  const requests = useRequests(period?.key ?? "");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  if (!period) return <p className="text-muted">読み込み中…</p>;
  return <Dashboard period={period} requests={requests} shareUrl={`${origin}/request`} />;
}

function Dashboard({
  period,
  requests,
  shareUrl,
}: {
  period: Period;
  requests: Record<string, ShiftRequest>;
  shareUrl: string;
}) {
  const staff = demoFacility.staff;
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
    `【勤務希望の提出のお願い】\n${period.month}月分の勤務希望がまだ届いていない方へ。\n` +
    `${formatDate(period.deadline)}までに、次のURLから提出をお願いします。\n${shareUrl}`;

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

      <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <h2 className="font-bold">提出用URLを共有する</h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            readOnly
            value={shareUrl}
            aria-label="提出用URL"
            className="min-w-0 flex-1 rounded-lg border border-line bg-background px-3 py-2 text-sm"
          />
          <CopyButton text={shareUrl} label="URLをコピー" />
        </div>
      </section>

      <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">未提出の職員（{missing.length}人）</h2>
          {missing.length > 0 && <CopyButton text={reminder} label="催促文をコピー" />}
        </div>
        {missing.length === 0 ? (
          <p className="text-sm text-ok-ink">全員が提出しました。</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {missing.map((s) => (
              <li key={s.id} className="rounded-full bg-ng px-3 py-1 text-sm text-ng-ink">
                {s.name}（{groupName(s.unitId)}）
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
              </tr>
            </thead>
            <tbody>
              {groupOrder.flatMap((groupId) =>
                staff
                  .filter((s) => s.unitId === groupId)
                  .map((s) => {
                    const r = requests[s.id];
                    const kinds = Object.values(r?.days ?? {});
                    const done = !!r?.submittedAt;
                    return (
                      <tr key={s.id} className="border-t border-line">
                        <td className="px-3 py-2 text-muted whitespace-nowrap">{groupName(s.unitId)}</td>
                        <td className="px-3 py-2 font-bold whitespace-nowrap">
                          {s.name}
                          <span className="ml-1 text-xs font-normal text-muted">
                            {s.unitId === "other" ? `${s.role}・${s.employment}` : s.employment}
                          </span>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {done ? (
                            <span className="text-ok-ink">提出済み {formatDateTime(r!.submittedAt!)}</span>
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
                      </tr>
                    );
                  }),
              )}
            </tbody>
          </table>
        </div>
      </section>

      <DemoControls period={period} />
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

function CopyButton({ text, label }: { text: string; label: string }) {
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
      className="rounded-lg border border-accent px-4 py-2 text-sm font-bold text-accent whitespace-nowrap"
    >
      {copied ? "コピーしました" : label}
    </button>
  );
}

function DemoControls({ period }: { period: Period }) {
  const [confirmClear, setConfirmClear] = useState(false);
  return (
    <section className="space-y-2 rounded-xl border border-dashed border-line p-4">
      <h2 className="text-sm font-bold">デモ用の操作</h2>
      <p className="text-xs text-muted">データはこのブラウザの中だけに保存されます。</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            replaceAllRequests(period.key, buildSampleRequests(period));
            setConfirmClear(false);
          }}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white"
        >
          サンプルの提出データを入れる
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
    </section>
  );
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
