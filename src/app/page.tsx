import Link from "next/link";
import { demoFacility } from "@/lib/demo-data";

const REPO = "https://github.com/kofu-sha24/work-schedule";

const steps = [
  {
    title: "集める",
    body: "希望はスマホで提出。催促も転記もいりません",
  },
  {
    title: "作る",
    body: "基準をチェックしながら自動作成。組めないときは理由が見えます",
  },
  {
    title: "届ける",
    body: "確定した勤務表は、職員のスマホにそのまま公開",
  },
];

const featureGroups = [
  {
    title: "希望を集める",
    items: [
      "職員は専用URLからスマホで提出（希望休・勤務不可・夜勤不可の3種類）",
      "未提出者は一覧で把握でき、名前を出さない催促文をコピーできる",
      "電話や口頭で聞いた希望は管理者が代理入力でき、「誰が入れたか」が残る",
    ],
  },
  {
    title: "勤務表を作る",
    items: [
      "配置基準（ユニットごとに日中常時1人以上、夜勤2人以上、常勤換算3:1など）を自動チェック。直すべきマスは赤、できれば直したいマスは黄",
      "ボタン一つで自動作成。先に手で決めたマスは固定され、自動では書き換えられない。直後に「前に戻す」もできる",
      "組めないときは「5日のひまわりユニットの配置」と「職員4人の勤務不可」のように、ぶつかっている条件を表示",
      "編集中の下書きは自動で残るので、タブを移っても作業が消えない",
    ],
  },
  {
    title: "先読みと公平",
    items: [
      "介助の量から30分ごとの必要人数を出し、手薄な時間帯をヒートマップで表示（日付ごと／曜日ごとの平均）。自動作成も手薄な時間が減るように組む（デモでは約3割減）",
      "夜勤・土日・早番・遅番の回数と希望休が通った割合を職員ごとに表示。直近3か月・6か月でも比べられ、自動作成は前月までの偏りを少しずつ取り戻す",
    ],
  },
  {
    title: "職員に届ける",
    items: [
      "「確定して公開」した時点の勤務表を、職員が自分の分だけスマホで確認できる。公開後に直しても、再公開するまでは前の内容が見える",
    ],
  },
  {
    title: "施設に合わせる",
    items: [
      "職員・ユニットの追加や変更、退職の切り替え（記録は消えない）",
      "「一緒に入れない組み合わせ」を必ず／なるべくの2段階で登録できる",
      "勤務日数の目安は、その月の公休数や週の勤務日数から自動計算（祝日もアプリ内で計算）",
    ],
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
        <h1 className="text-2xl font-bold leading-snug sm:text-3xl">勤務表づくりの悩み、まるごと解決。</h1>
        <p className="font-bold">特養の勤務表づくりを、希望集めから自動作成まで楽にする</p>
        <p className="leading-relaxed text-muted">
          希望を集めて、配置基準を守って自動で組み、確定したら職員に届ける。特養の勤務表づくりの流れ全部を、一つのアプリでまかなえます。
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">流れは3ステップ</h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="rounded-lg border border-line bg-surface p-4">
              <p className="font-bold">
                <span className="mr-2 font-bold text-accent">{i + 1}</span>
                {s.title}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="try-title" className="space-y-4 rounded-2xl border-2 border-accent bg-accent/5 p-4 sm:p-6">
        <div className="space-y-1">
          <p className="text-xs font-bold tracking-[0.2em] text-accent">{demo ? "TRY IT" : "OPEN"}</p>
          <h2 id="try-title" className="text-xl font-bold sm:text-2xl">
            {demo ? "触ってみる" : "画面を開く"}
            {demo && <span className="ml-2 align-middle text-sm font-bold text-accent">ログイン不要・すぐ試せます</span>}
          </h2>
          <p className="text-sm text-muted">管理者と職員、2つの立場で使えます。</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Link href="/admin" className="group rounded-xl border-t-4 border-accent bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <p className="flex items-center gap-2 text-lg font-bold text-accent">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm text-white">1</span>
              管理者として使う
            </p>
            <p className="mt-2 text-sm leading-relaxed">
              {demo
                ? "「サンプルの提出データを入れる」を押してから、勤務表のタブで「自動で作る」を試せます。"
                : "提出状況・勤務表・手薄な時間帯・公平性を見ます（ログインが必要です）。"}
            </p>
            <span className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white group-hover:opacity-90">管理画面を開く →</span>
          </Link>
          <Link href="/request" className="group rounded-xl border-t-4 border-accent bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <p className="flex items-center gap-2 text-lg font-bold text-accent">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm text-white">2</span>
              職員として希望を出す
            </p>
            <p className="mt-2 text-sm leading-relaxed">次の勤務表に向けた希望休・勤務不可・夜勤不可を、カレンダーで入力します。</p>
            <span className="mt-4 inline-block rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white group-hover:opacity-90">希望を出す画面を開く →</span>
          </Link>
        </div>
        {demo && <p className="text-xs text-muted">デモのため、入力したデータはこのブラウザの中だけに保存されます。ほかの人には見えません。</p>}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">なぜ作ったか</h2>
        <p className="leading-relaxed text-muted">
          勤務表づくりには、希望の回収・催促・転記と、配置基準を守りながらの組み合わせに、毎月多くの時間がかかります。働く側の不満で最も多いのは「シフトの確定が遅い」こと。
          基準は必ず守り、希望はなるべく守る。組めないときは、その理由まで見える。それがこのアプリの考え方です。
        </p>
      </section>

      <section aria-labelledby="features-title" className="space-y-4 rounded-2xl border-2 border-accent bg-accent/5 p-4 sm:p-6">
        <div className="space-y-1">
          <p className="text-xs font-bold tracking-[0.2em] text-accent">FEATURES</p>
          <h2 id="features-title" className="text-xl font-bold sm:text-2xl">
            できること
            <span className="ml-2 align-middle text-sm font-bold text-accent">
              {featureGroups.length}つの分野・{featureGroups.reduce((n, g) => n + g.items.length, 0)}の機能
            </span>
          </h2>
          <p className="text-sm text-muted">勤務表づくりの「集める・作る・届ける」と、その前後まで。</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {featureGroups.map((g, i) => (
            <div
              key={g.title}
              className={`rounded-xl border-t-4 border-accent bg-surface p-4 shadow-sm ${i === featureGroups.length - 1 && featureGroups.length % 2 === 1 ? "sm:col-span-2" : ""}`}
            >
              <p className="flex items-center gap-2 text-lg font-bold text-accent">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-sm text-white">{i + 1}</span>
                {g.title}
              </p>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed">
                {g.items.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span aria-hidden className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/15 text-xs font-bold text-accent">
                      ✓
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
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

      <section className="space-y-2 rounded-xl border border-line bg-surface p-5">
        <h2 className="font-bold">ご相談について</h2>
        <p className="text-sm leading-relaxed text-muted">
          勤務の種類やルールは施設ごとに異なるため、実際の導入では御施設の運用に合わせて作り込みます。勤務表づくりに限らず、介護・保育など人手とルールの多い現場の業務効率化（自動化・ツール開発）のご相談を承っています。
        </p>
        <p className="border-t border-line pt-3 text-[15px]">
          つくった人: 光風舎 小原由加 —{" "}
          <a href="https://kofu-sha24.github.io/kofusha-portfolio/" className="font-bold text-accent underline">
            ほかの作品とご相談はポートフォリオサイトへ
          </a>
        </p>
      </section>

      <p className="text-xs text-muted">施設・職員はすべて架空です。</p>
    </div>
  );
}
