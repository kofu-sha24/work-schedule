import Link from "next/link";
import { demoFacility } from "@/lib/demo-data";

const steps = [
  { title: "希望提出サイト", status: "完了", body: "職員ごとの専用URLから、スマホで希望休・勤務不可日を出す。管理者は未提出者がすぐ分かる。" },
  { title: "勤務表画面", status: "次", body: "月の勤務表を表で表示し、手で直せる。配置基準を満たさないマスを色で示す。" },
  { title: "自動作成", status: "予定", body: "ルールを満たす勤務表をボタン一つで作る。組めないときは、どの条件を緩めれば組めるかを示す。" },
  { title: "手薄な時間帯の予測", status: "予定", body: "介助の量から時間帯ごとの必要人数を出し、配置人数との差をヒートマップで示す。" },
  { title: "公平性の表示", status: "予定", body: "夜勤や土日の回数の偏りを、職員ごとにグラフで示す。" },
];

export default function Home() {
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <p className="text-sm text-muted">{demoFacility.name}・デモ</p>
        <h1 className="text-2xl font-bold leading-snug">
          特養の勤務表づくりを、
          <br className="sm:hidden" />
          希望集めから楽にする
        </h1>
        <p className="text-muted leading-relaxed">
          勤務表の作成には、希望の回収・催促・転記に多くの時間がかかります。
          働く側の不満で最も多いのは「シフトの確定が遅い」ことでした。
          このアプリは、希望の提出から勤務表の自動作成までを一つにまとめることを目指しています。
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/request"
          className="rounded-xl border border-line bg-surface p-5 hover:border-accent transition-colors"
        >
          <p className="font-bold text-lg">職員として希望を出す</p>
          <p className="mt-1 text-sm text-muted">次の勤務表に向けた希望休・勤務不可日をカレンダーで入力します。</p>
        </Link>
        <Link
          href="/admin"
          className="rounded-xl border border-line bg-surface p-5 hover:border-accent transition-colors"
        >
          <p className="font-bold text-lg">管理者として提出状況を見る</p>
          <p className="mt-1 text-sm text-muted">提出済み・未提出の職員と、希望が集中している日が分かります。</p>
        </Link>
      </section>

      <section className="space-y-3">
        <h2 className="font-bold text-lg">開発の進め方</h2>
        <ol className="space-y-2">
          {steps.map((step, i) => (
            <li key={step.title} className="flex gap-3 rounded-lg border border-line bg-surface p-3">
              <span className="font-bold text-muted w-5 shrink-0">{i + 1}</span>
              <div className="min-w-0">
                <p className="font-bold">
                  {step.title}
                  <span
                    className={`ml-2 rounded px-1.5 py-0.5 text-xs font-normal ${
                      step.status === "完了" ? "bg-ok text-ok-ink" : "bg-background text-muted"
                    }`}
                  >
                    {step.status}
                  </span>
                </p>
                <p className="text-sm text-muted">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <p className="text-xs text-muted">
        施設・職員はすべて架空です。
        {process.env.NEXT_PUBLIC_SUPABASE_URL ? "" : "デモモードのため、入力したデータはこのブラウザの中だけに保存されます。"}
      </p>
    </div>
  );
}
