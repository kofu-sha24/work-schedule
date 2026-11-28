import Link from "next/link";
import { demoFacility } from "@/lib/demo-data";

const REPO = "https://github.com/kofu-sha24/work-schedule";

const features = [
  {
    title: "希望の提出",
    body: "職員は自分専用のURLから、スマホで希望休・勤務不可・夜勤不可をカレンダーに入れて出す。管理者は未提出者と、休み希望が集中する日がすぐ分かる。電話で聞いた希望は管理者が代わりに入れられる。確定した勤務表は、同じURLで本人の分だけ見られる。",
  },
  {
    title: "勤務表とルールのチェック",
    body: "職員×日付の表に勤務を入れると、法令の配置基準（各ユニットに日中常時1人、夜勤2人など）や希望に合わないマスを、赤（必ず直す）と黄（なるべく直す）で示す。",
  },
  {
    title: "理由が見える自動作成",
    body: "ボタン一つで、基準を必ず守り、希望はなるべく守る勤務表を作る（Python・OR-Tools）。組めないときは「5日のひまわりユニットの配置」と「4人の勤務不可」のように、ぶつかっている条件を示す。",
  },
  {
    title: "手薄な時間帯の予測",
    body: "起床・食事・入浴・就寝などの介助の量から30分ごとの必要人数を出し、配置人数との差をヒートマップで示す。自動作成も、手薄な時間が減るように組む。",
  },
  {
    title: "公平性の表示",
    body: "夜勤・土日・早番・遅番の回数と、希望休が通った割合を職員ごとに並べ、同じ立場の人の平均より多い・少ない人に印を付ける。直近3か月・6か月の合計でも比べられ、自動作成は前の月までの偏りを少しずつ取り戻す。",
  },
];

const tech = [
  "Next.js 15（App Router）・React 19・TypeScript・Tailwind CSS",
  "Supabase（PostgreSQL・認証・行レベルセキュリティ）",
  "Python・OR-Tools（CP-SAT）を Vercel の関数として実行",
  "Vitest・pytest による自動テスト",
];

export default function Home() {
  const demo = !process.env.NEXT_PUBLIC_SUPABASE_URL;
  return (
    <div className="space-y-10">
      <section className="space-y-3">
        <p className="text-sm text-muted">{demoFacility.name}・ポートフォリオ作品</p>
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">
          特養の勤務表づくりを、
          <br className="sm:hidden" />
          希望集めから自動作成まで楽にする
        </h1>
        <p className="leading-relaxed text-muted">
          勤務表の作成には、希望の回収・催促・転記と、配置基準を守りながらの組み合わせに多くの時間がかかります。
          働く側の不満で最も多いのは「シフトの確定が遅い」ことでした。このアプリは、希望の提出から勤務表の自動作成、
          手薄な時間帯の予測、公平性の確認までを一つにまとめています。
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">{demo ? "触ってみる" : "画面を開く"}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Link href="/admin" className="rounded-xl border-2 border-accent bg-surface p-5 transition-colors hover:bg-background">
            <p className="text-lg font-bold text-accent">管理者として使う →</p>
            <p className="mt-1 text-sm text-muted">
              {demo
                ? "「サンプルの提出データを入れる」を押してから、勤務表のタブで「自動で作る」を試せます。"
                : "提出状況・勤務表・手薄な時間帯・公平性を見ます（ログインが必要です）。"}
            </p>
          </Link>
          <Link href="/request" className="rounded-xl border border-line bg-surface p-5 transition-colors hover:border-accent">
            <p className="text-lg font-bold">職員として希望を出す →</p>
            <p className="mt-1 text-sm text-muted">次の勤務表に向けた希望休・勤務不可・夜勤不可を、カレンダーで入力します。</p>
          </Link>
        </div>
        {demo && <p className="text-xs text-muted">デモのため、入力したデータはこのブラウザの中だけに保存されます。ほかの人には見えません。</p>}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">できること</h2>
        <ol className="space-y-2">
          {features.map((f, i) => (
            <li key={f.title} className="flex gap-3 rounded-lg border border-line bg-surface p-4">
              <span className="w-5 shrink-0 font-bold text-accent">{i + 1}</span>
              <div className="min-w-0">
                <p className="font-bold">{f.title}</p>
                <p className="text-sm leading-relaxed text-muted">{f.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-line bg-surface p-5">
          <h2 className="font-bold">使った技術</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
            {tech.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
        <div className="space-y-2 rounded-xl border border-line bg-surface p-5">
          <h2 className="font-bold">なぜこう作ったか</h2>
          <p className="text-sm text-muted">対象を特養にした理由、ルールの分け方、自動作成の方法など、設計の判断を理由つきでまとめています。</p>
          <div className="flex flex-wrap gap-3 text-sm">
            <a href={`${REPO}/blob/main/docs/design-decisions.md`} className="font-bold text-accent underline" target="_blank" rel="noreferrer">
              設計判断のメモ
            </a>
            <a href={REPO} className="font-bold text-accent underline" target="_blank" rel="noreferrer">
              ソースコード（GitHub）
            </a>
          </div>
        </div>
      </section>

      <p className="text-xs text-muted">施設・職員はすべて架空です。</p>
    </div>
  );
}
