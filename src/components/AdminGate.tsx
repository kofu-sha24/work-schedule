"use client";

import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useDemoFacility, useDemoPairs } from "@/lib/facility-store";
import type { Period } from "@/lib/period";
import { errorMessage, fetchAdminData, isCurrentUserAdmin, type AdminStaff } from "@/lib/remote";
import { useRequests } from "@/lib/storage";
import { getSupabase, isSupabaseEnabled } from "@/lib/supabase";
import { useTargetPeriod } from "@/lib/use-period";
import type { ShiftRequest, Staff, StaffPair, Unit } from "@/lib/types";

export type AdminMode =
  | { kind: "demo"; shareUrl: string }
  | { kind: "remote"; origin: string; tokens: Record<string, string> };

/** 管理者向けの画面が受け取るデータ */
export interface AdminContext {
  period: Period;
  /** 在籍している職員（退職した人は入れない） */
  staff: Staff[];
  /** 退職した人も含めた全員（「職員情報」タブで使う） */
  allStaff: Staff[];
  /** 一緒に入れたくない組み合わせ */
  pairs: StaffPair[];
  units: Unit[];
  requests: Record<string, ShiftRequest>;
  mode: AdminMode;
  /** データを読み直す（本番モード）。デモモードでは自動で反映されるので何もしない */
  reload: () => void;
}

type Render = (ctx: AdminContext) => React.ReactNode;

/**
 * 管理者向けの画面の入り口。
 * デモモードならそのまま、本番モードならログインと管理者の確認をしてから、中身（children）を表示する。
 * ユニットと職員は、デモモードではこのブラウザに保存したもの、本番モードでは Supabase の表から読む。
 */
export default function AdminGate({ children }: { children: Render }) {
  return (
    <div className="space-y-6">
      <AdminTabs />
      {isSupabaseEnabled ? <RemoteAdmin render={children} /> : <DemoAdmin render={children} />}
    </div>
  );
}

function AdminTabs() {
  const pathname = usePathname();
  const tabs = [
    { href: "/admin", label: "提出状況" },
    { href: "/admin/schedule", label: "勤務表" },
    { href: "/admin/heatmap", label: "手薄な時間帯" },
    { href: "/admin/fairness", label: "公平性" },
    { href: "/admin/staff", label: "職員情報" },
  ];
  return (
    <nav className="grid grid-cols-3 gap-1.5 rounded-xl border border-line bg-surface p-1.5 shadow-sm sm:grid-cols-5" aria-label="管理者メニュー">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-lg px-3 py-2.5 text-center text-base font-bold transition-colors ${
              active ? "bg-accent text-white shadow" : "text-foreground hover:bg-background"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

function useOrigin() {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  return origin;
}

/** デモモード: ログインなし、データはブラウザに保存 */
function DemoAdmin({ render }: { render: Render }) {
  const period = useTargetPeriod();
  const requests = useRequests(period?.key ?? "");
  const origin = useOrigin();
  const facility = useDemoFacility();
  const pairs = useDemoPairs();

  if (!period) return <p className="text-muted">読み込み中…</p>;
  return (
    <>
      {render({
        period,
        staff: facility.staff.filter((s) => !s.retired),
        allStaff: facility.staff,
        pairs,
        units: facility.units,
        requests,
        mode: { kind: "demo", shareUrl: `${origin}/request` },
        reload: () => {},
      })}
    </>
  );
}

/** 本番モード: 管理者としてログインし、Supabase のデータを見る */
function RemoteAdmin({ render }: { render: Render }) {
  const period = useTargetPeriod();
  const origin = useOrigin();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [admin, setAdmin] = useState<boolean | undefined>(undefined);
  const [data, setData] = useState<{ staff: AdminStaff[]; units: Unit[]; pairs: StaffPair[]; requests: Record<string, ShiftRequest> } | null>(null);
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
      {data &&
        render({
          period,
          staff: data.staff.filter((s) => !s.retired),
          allStaff: data.staff,
          pairs: data.pairs,
          units: data.units,
          requests: data.requests,
          mode: { kind: "remote", origin, tokens },
          reload: load,
        })}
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

