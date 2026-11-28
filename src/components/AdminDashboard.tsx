"use client";

import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { demoFacility, groupName, groupOrder } from "@/lib/demo-data";
import { formatDate, formatDateTime, weekdayLabel, weekdayOf, type Period } from "@/lib/period";
import { errorMessage, fetchAdminData, isCurrentUserAdmin, type AdminStaff } from "@/lib/remote";
import { buildSampleRequests } from "@/lib/sample-requests";
import { replaceAllRequests, useRequests } from "@/lib/storage";
import { getSupabase, isSupabaseEnabled } from "@/lib/supabase";
import { useTargetPeriod } from "@/lib/use-period";
import type { ShiftRequest, Staff } from "@/lib/types";

/** 1日に休み希望がこの人数以上集まったら「集中」として目立たせる */
const CROWDED_THRESHOLD = 4;

type Mode =
  | { kind: "demo"; shareUrl: string }
  | { kind: "remote"; origin: string; tokens: Record<string, string> };

export default function AdminDashboard() {
  return isSupabaseEnabled ? <RemoteAdmin /> : <DemoAdmin />;
}

function useOrigin() {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  return origin;
}

/** デモモード: ログインなし、データはブラウザに保存 */
function DemoAdmin() {
  const period = useTargetPeriod();
  const requests = useRequests(period?.key ?? "");
  const origin = useOrigin();

  if (!period) return <p className="text-muted">読み込み中…</p>;
  return (
    <div className="space-y-6">
      <Dashboard
        period={period}
        staff={demoFacility.staff}
        requests={requests}
        mode={{ kind: "demo", shareUrl: `${origin}/request` }}
      />
      <DemoControls period={period} />
    </div>
  );
}

/** 本番モード: 管理者としてログインし、Supabase のデータを見る */
function RemoteAdmin() {
  const period = useTargetPeriod();
  const origin = useOrigin();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [admin, setAdmin] = useState<boolean | undefined>(undefined);
  const [data, setData] = useState<{ staff: AdminStaff[]; requests: Record<string, ShiftRequest> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = getSupabase();
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => sub.subscription.unsubscribe();
  }, []);

  const load = useCallback(async () => {
    if (!period) return;
    setLoading(true);
    setError(null);
    try {
      const isAdmin = await isCurrentUserAdmin();
      setAdmin(isAdmin);
      if (isAdmin) setData(await fetchAdminData(period.key));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [period]);

  const userId = session?.user.id;
  useEffect(() => {
    if (userId) load();
    else {
      setAdmin(undefined);
      setData(null);
    }
  }, [userId, load]);

  if (!period || session === undefined) return <p className="text-muted">読み込み中…</p>;
  if (!session) return <LoginForm />;

  const tokens: Record<string, string> = {};
  data?.staff.forEach((s) => (tokens[s.id] = s.accessToken));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted">{session.user.email} でログイン中</span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="rounded-lg border border-line px-3 py-1.5 font-bold disabled:opacity-50"
          >
            {loading ? "更新中…" : "最新にする"}
          </button>
          <button
            type="button"
            onClick={() => getSupabase().auth.signOut()}
            className="rounded-lg border border-line px-3 py-1.5 font-bold"
          >
            ログアウト
          </button>
        </div>
      </div>
      {error && <p className="rounded-lg bg-ng p-3 text-sm text-ng-ink">{error}</p>}
      {admin === false && (
        <div className="space-y-2 rounded-xl border border-line bg-surface p-5 text-sm">
          <p className="font-bold">このアカウントには管理者の権限がありません。</p>
          <p className="text-muted">
            Supabase の SQL Editor で、次の文を実行すると管理者になります（ユーザーID: {session.user.id}）。
          </p>
          <pre className="overflow-x-auto rounded-lg bg-background p-3 text-xs">
            {`insert into public.admins (user_id) values ('${session.user.id}');`}
          </pre>
        </div>
      )}
      {data && (
        <Dashboard
          period={period}
          staff={data.staff}
          requests={data.requests}
          mode={{ kind: "remote", origin, tokens }}
        />
      )}
    </div>
  );
}

function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    const { error } = await getSupabase().auth.signInWithPassword({ email, password });
    if (error) setError("ログインできませんでした。メールアドレスとパスワードを確認してください。");
    setSending(false);
  }

  return (
    <form onSubmit={signIn} className="mx-auto max-w-sm space-y-4 rounded-xl border border-line bg-surface p-6">
      <h1 className="text-lg font-bold">管理者ログイン</h1>
      <label className="block space-y-1 text-sm">
        <span className="font-bold">メールアドレス</span>
        <input
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-lg border border-line bg-background px-3 py-2"
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-bold">パスワード</span>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-lg border border-line bg-background px-3 py-2"
        />
      </label>
      {error && <p className="text-sm text-ng-ink">{error}</p>}
      <button
        type="submit"
        disabled={sending}
        className="w-full rounded-lg bg-accent px-4 py-2 font-bold text-white disabled:opacity-50"
      >
        {sending ? "確認中…" : "ログイン"}
      </button>
    </form>
  );
}

function Dashboard({
  period,
  staff,
  requests,
  mode,
}: {
  period: Period;
  staff: Staff[];
  requests: Record<string, ShiftRequest>;
  mode: Mode;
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
                {mode.kind === "remote" && <th className="whitespace-nowrap px-3 py-2">専用URL</th>}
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

function CopyButton({ text, label, small }: { text: string; label: string; small?: boolean }) {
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
